// frontend/src/components/create-events/create.js

"use client";
import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import StepIndicator from "./components/stepIndicator";
import BasicInfoStep from "./formSteps/basicFormStep";
import DateTimeLocationStep from "./formSteps/dateTimeLocationStep";
import TicketingStep from "./formSteps/ticketingStep";
import PaymentStep from "./formSteps/paymentStep";
import NavigationButtons from "./components/navigationButtons";
import toastAlert from "@/components/common/toast/toastAlert";
import { validateStep as validateFields } from "./stepValidation";

export default function CreateEventForm({
  formData,
  errors = {},
  onFormChange,
  onImageUpload,
  onSubmit,
  isSubmitting,
  isEditMode,
  onRemoveImage,
  uploadProgress = 0, //grayed out
}) {
  const [currentFormStep, setCurrentFormStep] = useState(1);
  const [stepErrors, setStepErrors] = useState({});

  // 1. LOADING STATE
  // Since useEventForm now sets formData immediately upon data arrival,
  // this check ensures we show a spinner until the hook is ready.
  if (!formData || (isEditMode && !formData.id)) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <Loader2 className="w-12 h-12 text-green-500 animate-spin mx-auto mb-4" />
          <p className="text-gray-400">Syncing event data...</p>
        </div>
      </div>
    );
  }

  // 2. HELPERS
  const handleInputChange = (field, value) => {
    setStepErrors((prev) => ({ ...prev, [field]: undefined }));
    onFormChange({ ...formData, [field]: value });
  };

  const handleTicketChange = (index, field, value) => {
    const updatedTickets = [...(formData.tickets || [])];
    // Ensure numeric fields are cast correctly if they come from input strings
    const finalValue =
      (field === "price" || field === "quantity") && value !== "" ? Number(value) : value;

    updatedTickets[index] = { ...updatedTickets[index], [field]: finalValue };
    setStepErrors((prev) => ({ ...prev, [`ticket_${index}_${field}`]: undefined }));
    onFormChange({ ...formData, tickets: updatedTickets });
  };

  // 3. STEP VALIDATION (rules live in stepValidation.js)
  const handleNext = () => {
    const fieldErrors = validateFields(currentFormStep, formData, { isEditMode });
    setStepErrors(fieldErrors);
    const first = Object.keys(fieldErrors)[0];
    if (first) {
      toastAlert.error(fieldErrors[first]);
      document.getElementById(first)?.focus();
      return;
    }
    setCurrentFormStep((s) => Math.min(4, s + 1));
  };

  // 4. STEP RENDERER
  const renderStep = () => {
    const commonProps = {
      formData,
      errors: { ...errors, ...stepErrors },
      handleInputChange,
      isEditMode,
      isSubmitting,
    };

    switch (currentFormStep) {
      case 1:
        return (
          <BasicInfoStep {...commonProps} handleImageUpload={onImageUpload} onRemoveImage={onRemoveImage} />
        );
      case 2:
        return <DateTimeLocationStep {...commonProps} />;
      case 3:
        return (
          <TicketingStep
            {...commonProps}
            handleTicketChange={handleTicketChange}
            addTicketTier={() =>
              onFormChange({
                ...formData,
                tickets: [
                  ...(formData.tickets || []),
                  {
                    id: `temp-${Date.now()}`,
                    tierName: "",
                    price: "",
                    quantity: "",
                    soldCount: 0,
                  },
                ],
              })
            }
            removeTicketTier={(i) =>
              onFormChange({
                ...formData,
                tickets: formData.tickets.filter((_, idx) => idx !== i),
              })
            }
          />
        );
      case 4:
        return <PaymentStep {...commonProps} />;
      default:
        return null;
    }
  };

  return (
    <div className="max-w-4xl mx-auto bg-gray-900 rounded-2xl border border-gray-700 overflow-hidden shadow-2xl transition-all duration-300">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (currentFormStep === 4 && !isSubmitting) {
            onSubmit();
          }
        }}
        className={`p-8 ${isSubmitting ? "opacity-70 pointer-events-none" : ""}`}
        noValidate
      >
        <StepIndicator currentStep={currentFormStep} />

        <div className="mt-8 min-h-[400px]">{renderStep()}</div>

        <NavigationButtons
          currentStep={currentFormStep}
          onPrevious={() => setCurrentFormStep((s) => Math.max(1, s - 1))}
          onNext={handleNext}
          isSubmitting={isSubmitting}
        />
      </form>
    </div>
  );
}
