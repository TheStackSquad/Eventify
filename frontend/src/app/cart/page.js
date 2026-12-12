// frontend/src/app/cart/page.js

"use client";

import { useState } from "react";
import { ShoppingCart } from "lucide-react";
import { useCart } from "@/context/cartContext";
import CartUI from "@/components/cart/cartUI";
import toastAlert from "@/components/common/toast/toastAlert";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCartTotals } from "@/app/checkout/utils/useCartTotals";

export default function CartPage() {
  const router = useRouter();
  const { items, itemCount, removeItem, clearCart, updateItemQuantity } =
    useCart();
  const [isProcessing, setIsProcessing] = useState(false);

  // One source of totals: the server's quote when NEXT_PUBLIC_USE_QUOTE=1, otherwise the existing math.
  const { totals, source, status, canPay, errorMessage, refetch } =
    useCartTotals(items);

  const handleQuantityChange = (cartId, newQuantity) => {
    updateItemQuantity(cartId, newQuantity);
  };

  const handleCheckout = () => {
    if (itemCount === 0) {
      toastAlert.error("Your cart is empty.");
      return;
    }
    if (!canPay) {
      toastAlert.error(
        status === "error"
          ? errorMessage || "We couldn't confirm your prices. Please try again."
          : totals.hasUnavailable
            ? "Some tickets in your cart can no longer be bought."
            : "Confirming your prices. One moment…",
      );
      return;
    }
    setIsProcessing(true);
    setTimeout(() => {
      setIsProcessing(false);
      router.push("/checkout");
    }, 500);
  };

  if (itemCount === 0) {
    return (
      <div className="max-w-4xl mx-auto py-16 px-4 text-center min-h-[60vh] flex flex-col justify-center items-center">
        <ShoppingCart size={64} className="text-red-300 mb-4" />
        <h1 className="text-3xl font-bold text-gray-800 mb-3">
          Your Cart is Empty
        </h1>
        <Link href="/" passHref>
          <button className="px-6 py-3 bg-red-600 text-white rounded-lg font-medium">
            Start Browsing Events
          </button>
        </Link>
      </div>
    );
  }

  return (
    <>
      {source === "quote" && status === "error" && (
        <div
          role="alert"
          className="mx-auto mt-6 flex max-w-7xl flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => refetch()}
            className="rounded-lg bg-red-600 px-3 py-1.5 text-white hover:bg-red-700"
          >
            Try again
          </button>
        </div>
      )}
      {totals.hasUnavailable && (
        <div
          role="alert"
          className="mx-auto mt-6 max-w-7xl rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-900"
        >
          Some tickets in your cart can no longer be bought. Please update your
          cart.
        </div>
      )}
      {source === "quote" && (status === "loading" || status === "stale") && (
        <p
          role="status"
          aria-live="polite"
          className="mx-auto mt-4 max-w-7xl px-4 text-sm text-gray-500"
        >
          Confirming your prices…
        </p>
      )}
      <CartUI
        items={items}
        itemCount={itemCount}
        subtotal={totals.subtotal}
        vatAmount={totals.vat}
        serviceFee={totals.serviceFee}
        total={totals.finalTotal}
        isProcessing={isProcessing}
        handleQuantityChange={handleQuantityChange}
        handleCheckout={handleCheckout}
        removeItem={removeItem}
        clearCart={clearCart}
      />
    </>
  );
}
