// frontend/src/utils/hooks/usePaystackIntegration.js
"use client";

import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { useCart } from "@/context/cartContext";
import toastAlert from "@/components/common/toast/toastAlert";
import backendInstance, { ENDPOINTS } from "@/axiosConfig/axios";
import {
  buildInitializePayload,
  createIdempotencyKeeper,
  initializeErrorMessage,
  needsFreshQuote,
  parseInitializeResponse,
  payloadSignature,
  shouldKeepKey,
} from "@/utils/initializeOrder";

export function usePaystackIntegration({
  email,
  metadata,
  // The server's quoted total for this cart, in kobo. Sent so the server can refuse a different total.
  expectedTotalKobo,
  // False while prices are loading, stale or failed: the buyer must not pay an unconfirmed total.
  canPay = true,
  // Called after a PRICE_CHANGED or SOLD_OUT answer so the page can price the cart again.
  onNeedsFreshQuote,
  // ✅ navigate is injectable for testability. Production callers omit it;
  // the default is identical to the original window.location.href assignment.
  navigate = (url) => {
    window.location.href = url;
  },
}) {
  const cart = useCart();

  const items = useMemo(() => {
    return cart?.items || [];
  }, [cart?.items]);

  const [isLoading, setIsLoading] = useState(false);
  const initRequestControllerRef = useRef(null);
  // One Idempotency-Key per distinct order: retrying the same order cannot reserve its tickets twice.
  const idempotencyRef = useRef(null);
  if (idempotencyRef.current === null) {
    idempotencyRef.current = createIdempotencyKeeper();
  }

  const isValidEmail = (value) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    return emailRegex.test(value?.trim() || "");
  };

  const handlePayment = useCallback(async () => {
    if (!isValidEmail(email)) {
      toastAlert.error("Please provide a valid email address.");
      return;
    }
    if (!items?.length) {
      toastAlert.error("Your cart is empty.");
      return;
    }
    if (!canPay) {
      toastAlert.error(
        "We're still confirming your prices. Please wait a moment.",
      );
      return;
    }

    setIsLoading(true);

    initRequestControllerRef.current?.abort();
    const controller = new AbortController();
    initRequestControllerRef.current = controller;

    try {
      const payload = buildInitializePayload({
        customer: {
          email,
          firstName: metadata?.customer_info?.firstName,
          lastName: metadata?.customer_info?.lastName,
          phone: metadata?.customer_info?.phone,
        },
        items,
        expectedTotalKobo,
      });
      const idempotencyKey = idempotencyRef.current.keyFor(
        payloadSignature(payload),
      );

      const response = await backendInstance.post(
        ENDPOINTS.ORDERS.INITIALIZE,
        payload,
        {
          signal: controller.signal,
          timeout: 30000,
          headers: { "Idempotency-Key": idempotencyKey },
        },
      );

      const outcome = parseInitializeResponse(response.data);

      if (outcome.kind === "redirect") {
        idempotencyRef.current.reset();
        try {
          navigate(outcome.url);
        } catch (redirectError) {
          console.error("Redirect failed:", redirectError);
          toastAlert.error("Please allow pop-ups to continue to payment.");
          const link = document.createElement("a");
          link.href = outcome.url;
          link.target = "_blank";
          link.click();
        }
        return; // the page is leaving: keep the button busy until it does
      }

      if (outcome.kind === "free") {
        // Nothing to pay: the order and its tickets already exist.
        idempotencyRef.current.reset();
        navigate(
          `/checkout/confirmation?reference=${encodeURIComponent(outcome.reference ?? "")}`,
        );
        return;
      }

      throw new Error(outcome.message);
    } catch (error) {
      if (backendInstance.isCancel(error)) return;

      if (!shouldKeepKey(error)) idempotencyRef.current.reset();
      if (needsFreshQuote(error)) onNeedsFreshQuote?.();

      toastAlert.error(
        initializeErrorMessage(error, {
          online: typeof navigator === "undefined" || navigator.onLine,
        }),
      );
      setIsLoading(false);
    }
  }, [
    email,
    items,
    metadata,
    navigate,
    canPay,
    expectedTotalKobo,
    onNeedsFreshQuote,
  ]);

  useEffect(() => {
    return () => {
      initRequestControllerRef.current?.abort();
    };
  }, []);

  return {
    handlePayment,
    isLoading,
    isReady: isValidEmail(email) && items?.length > 0 && canPay,
  };
}
