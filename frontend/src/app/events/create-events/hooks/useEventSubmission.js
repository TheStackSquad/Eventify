// frontend/src/app/events/create-events/hooks/useEventSubmission.js
import { useState, useCallback } from "react";
import { useCreateEvent, useUpdateEvent } from "@/utils/hooks/useEvents";
import { prepareEventPayload } from "../utils/eventTransformers";
import {
  handleImageUpload,
  deleteImage,
  validateEventForm,
} from "../services/eventServices";
import toastAlert from "@/components/common/toast/toastAlert";
import { ROUTES } from "@/utils/constants/globalConstants";
import {
  ERROR_MESSAGES,
  SUCCESS_MESSAGES,
} from "@/utils/constants/errorMessages";
import { INITIAL_FORM_DATA } from "@/components/create-events/constants/formConfig";

const IS_DEV = process.env.NODE_ENV === "development";
const debug = (...args) => {
  if (IS_DEV) console.log(...args);
};

const isVercelBlobUrl = (url) =>
  typeof url === "string" && url.includes("blob.vercel-storage.com");

export default function useEventSubmission(
  eventId,
  userId,
  setFormData,
  setErrors,
  router,
  initialData = null,
) {
  // State Management
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [currentStep, setCurrentStep] = useState("");

  // Hooks
  const createEventMutation = useCreateEvent(userId);
  const updateEventMutation = useUpdateEvent(userId);

  // Main Submission Handler
  const handleSubmit = useCallback(
    async (finalFormData) => {
      debug("[useEventSubmission] start", eventId ? "update" : "create");

      // 1. Initial Validation & ID Checks
      if (eventId && (eventId === "undefined" || eventId === undefined)) {
        toastAlert.error("Invalid event ID. Please refresh and try again.");
        return;
      }

      if (!userId) {
        toastAlert.error(ERROR_MESSAGES.AUTH_REQUIRED);
        return;
      }

      // Form Validation. Only an event being EDITED has an original to compare with;
      // create mode used to pass INITIAL_FORM_DATA here and trigger the edit-mode rules.
      const {
        isValid,
        errors: validationErrors,
        errorMap,
      } = validateEventForm(finalFormData, eventId ? initialData : null);
      if (!isValid) {
        if (setErrors && errorMap) setErrors(errorMap);
        validationErrors.forEach((err) => toastAlert.error(err));
        return;
      }

      // 2. State Initialization
      setIsSubmitting(true);
      setSubmitError(null);
      if (setErrors) setErrors({});

      let newImageUrl = null;
      let shouldRollbackImage = false;

      try {
        // 3. Image Upload Logic
        const imageValue =
          finalFormData.eventImageFile || finalFormData.eventImage;
        const isNewFile =
          imageValue instanceof File ||
          (imageValue && typeof imageValue !== "string");

        if (isNewFile) {
          setCurrentStep("Uploading image...");
          setUploadProgress(30);
          newImageUrl = await handleImageUpload(imageValue, eventId || "new");
          shouldRollbackImage = true;
          setUploadProgress(60);
        } else {
          newImageUrl = imageValue;
        }

        // 4. Prepare API payload (the uploaded URL wins over the form's image: E7)
        const finalPayload = prepareEventPayload(finalFormData, newImageUrl, {
          isUpdate: !!eventId,
        });

        // 5. Database Operation (Update vs Create)
        if (eventId) {
          setCurrentStep("Updating event...");
          const oldImageUrl = initialData?.eventImage;

          const result = await updateEventMutation.mutateAsync({
            eventId: eventId,
            updates: finalPayload,
          });

          // The event is saved: from here on a later failure must not delete the new image.
          shouldRollbackImage = false;

          // Success Sequence for Update
          setUploadProgress(100);
          setCurrentStep("Update Successful!");

          if (isNewFile && newImageUrl) {
            const savedImage =
              result?.eventImage ?? result?.data?.eventImage ?? result?.event?.eventImage;
            if (savedImage === newImageUrl) {
              // The server now points at the new image: the old one can go.
              if (
                oldImageUrl &&
                oldImageUrl !== newImageUrl &&
                isVercelBlobUrl(oldImageUrl)
              ) {
                deleteImage(oldImageUrl).catch((err) =>
                  console.warn("Old image cleanup failed:", err),
                );
              }
              toastAlert.success(
                SUCCESS_MESSAGES.EVENT_UPDATED || "Changes saved successfully!",
              );
            } else if (savedImage) {
              // Saved, but the server did not take the new image: keep the old one, drop the unused upload.
              deleteImage(newImageUrl).catch((err) =>
                console.warn("Unused image cleanup failed:", err),
              );
              toastAlert.error(
                "Your changes were saved, but the new cover image was not applied. Please try uploading it again.",
              );
            } else {
              // The answer does not say which image was saved: delete neither.
              toastAlert.success(
                SUCCESS_MESSAGES.EVENT_UPDATED || "Changes saved successfully!",
              );
            }
          } else {
            toastAlert.success(
              SUCCESS_MESSAGES.EVENT_UPDATED || "Changes saved successfully!",
            );
          }
        } else {
          setCurrentStep("Creating event...");
          await createEventMutation.mutateAsync({ ...finalPayload, ticketTiers: finalPayload.tickets });
          shouldRollbackImage = false; // the event exists; keep its image

          // Success Sequence for Creation
          setUploadProgress(100);
          setCurrentStep("Event Created!");
          toastAlert.success(
            SUCCESS_MESSAGES.EVENT_CREATED || "Your event has been published!",
          );
          setFormData(INITIAL_FORM_DATA);
        }

        // 6. Navigation with UX Delay
        await new Promise((resolve) => setTimeout(resolve, 1000));
        router.push(ROUTES.BASE);
      } catch (error) {
        console.error("[useEventSubmission] failed:", error?.message);

        // A timed-out or dropped request may still have saved the event.
        const outcomeUnknown = ["ECONNABORTED", "ERR_NETWORK"].includes(error?.code);
        if (shouldRollbackImage && newImageUrl && !outcomeUnknown) {
          await deleteImage(newImageUrl).catch(() => {});
        }

        const msg =
          error.response?.data?.message || error.message || "Submission failed";
        toastAlert.error(msg);
        setSubmitError(error);
      } finally {
        setIsSubmitting(false);
        setUploadProgress(0);
        setCurrentStep("");
      }
    },
    [
      userId,
      eventId,
      initialData,
      createEventMutation,
      updateEventMutation,
      router,
      setFormData,
      setErrors,
    ],
  );

  // Return hook interface
  return {
    handleSubmit,
    isSubmitting,
    submitError,
    uploadProgress,
    currentStep,
  };
}
