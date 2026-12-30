// frontend/src/components/create-events/components/stepIndicator.js

const STEP_NAMES = ["Basics", "Date & place", "Tickets", "Payment"];

export default function StepIndicator({ currentStep }) {
  return (
    <ol className="grid grid-cols-4 gap-2 mb-8" aria-label="Progress">
      {STEP_NAMES.map((name, i) => (
        <li key={name} aria-current={currentStep === i + 1 ? "step" : undefined}>
          <div className={`h-1.5 rounded-full ${currentStep >= i + 1 ? "bg-green-500" : "bg-gray-700"}`} />
          <p className={`mt-2 text-xs sm:text-sm ${currentStep === i + 1 ? "font-semibold text-white" : "text-gray-400"}`}>
            {i + 1}. {name}
          </p>
        </li>
      ))}
    </ol>
  );
}
