// frontend/src/components/common/createInputFields.js

export const createInputField = ({
  label,
  type,
  name,
  value,
  onChange,
  placeholder,
  error,
  required = false,
  prefix,
  description,
  ...props
}) => {
  const id = props.id || name;
  const helpId = error ? `${id}-error` : description ? `${id}-help` : undefined;
  return (
    <div className="w-full">
      <label htmlFor={id} className="block text-sm font-medium text-gray-300 mb-2">
        {label} {required && <span className="text-red-400" aria-hidden="true">*</span>}
      </label>
      <div className="relative">
        {prefix && (
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
            <span className="text-gray-400 text-base font-semibold">{prefix}</span>
          </div>
        )}
        <input
          id={id}
          type={type}
          name={name}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={helpId}
          className={`w-full ${prefix ? "pl-10" : "px-4"} py-3 bg-gray-800 border rounded-lg text-white [color-scheme:dark] focus:ring-2 focus:ring-green-500 focus:border-transparent transition-colors ${
            error ? "border-red-500" : "border-gray-700"
          }`}
          {...props}
        />
      </div>
      {description && !error && (
        <p id={helpId} className="mt-1.5 text-xs text-gray-400">{description}</p>
      )}
      {error && (
        <p id={helpId} role="alert" className="text-red-400 text-sm mt-1">{error}</p>
      )}
    </div>
  );
};
