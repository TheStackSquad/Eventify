// frontend/src/components/create-events/formSteps/dateTimeLocationStep.js

import { createInputField } from "@/components/common/createInputFields";

export default function DateTimeLocationStep({ formData, errors, handleInputChange }) {
  const isPhysical = formData.eventType === "physical";

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-2xl font-bold text-white">Date, time and place</h3>
        <p className="mt-1 text-sm text-gray-400">Times are in {formData.timezone && formData.timezone !== "Africa/Lagos" ? formData.timezone : "Lagos time"}.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {createInputField({
            label: "Start date",
            type: "date",
            name: "startDate",
            value: formData.startDate || "",
            onChange: (e) => handleInputChange("startDate", e.target.value),
            error: errors.startDate,
            required: true,
          })}
        {createInputField({
            label: "Start time",
            type: "time",
            name: "startTime",
            value: formData.startTime || "",
            onChange: (e) => handleInputChange("startTime", e.target.value),
            error: errors.startTime,
            required: true,
          })}
        {createInputField({
            label: "End date",
            type: "date",
            name: "endDate",
            value: formData.endDate || "",
            onChange: (e) => handleInputChange("endDate", e.target.value),
            error: errors.endDate,
            required: true,
          })}
        {createInputField({
            label: "End time",
            type: "time",
            name: "endTime",
            value: formData.endTime || "",
            onChange: (e) => handleInputChange("endTime", e.target.value),
            error: errors.endTime,
            description: "Leave empty to run until midnight",
          })}
      </div>
      {isPhysical ? (
        <>
          {createInputField({
            label: "Venue name",
            type: "text",
            name: "venueName",
            value: formData.venueName || "",
            onChange: (e) => handleInputChange("venueName", e.target.value),
            error: errors.venueName,
            required: true,
            placeholder: "e.g. Lagos Convention Centre",
          })}
          {createInputField({
            label: "Venue address",
            type: "text",
            name: "venueAddress",
            value: formData.venueAddress || "",
            onChange: (e) => handleInputChange("venueAddress", e.target.value),
            error: errors.venueAddress,
            required: true,
            placeholder: "Street address",
          })}
          <div className="grid gap-4 sm:grid-cols-2">
            {createInputField({
            label: "City",
            type: "text",
            name: "city",
            value: formData.city || "",
            onChange: (e) => handleInputChange("city", e.target.value),
            error: errors.city,
            required: true,
          })}
            {createInputField({
            label: "State",
            type: "text",
            name: "state",
            value: formData.state || "",
            onChange: (e) => handleInputChange("state", e.target.value),
            error: errors.state,
            required: true,
          })}
          </div>
        </>
      ) : (
        <>
          {createInputField({
            label: "Platform",
            type: "text",
            name: "virtualPlatform",
            value: formData.virtualPlatform || "",
            onChange: (e) => handleInputChange("virtualPlatform", e.target.value),
            error: errors.virtualPlatform,
            required: true,
            placeholder: "e.g. Zoom, Google Meet",
          })}
          {createInputField({
            label: "Meeting link",
            type: "url",
            name: "meetingLink",
            value: formData.meetingLink || "",
            onChange: (e) => handleInputChange("meetingLink", e.target.value),
            error: errors.meetingLink,
            required: true,
            placeholder: "https://",
            description: "Only ticket holders should receive this",
          })}
        </>
      )}
    </div>
  );
}
