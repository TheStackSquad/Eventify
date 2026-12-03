// frontend/src/__tests__/vendors/vendorFormHandlerSubmit.test.js

import { renderHook, act } from "@testing-library/react";

const mockSubmit = jest.fn();
let mockSuccessCallback;
jest.mock("@/app/vendor/hooks/useVendorSubmission", () => ({
  __esModule: true,
  default: (vendorId, userId, onSuccess) => {
    mockSuccessCallback = onSuccess;
    return { handleSubmit: mockSubmit, isSubmitting: false, uploadProgress: 0 };
  },
}));

let mockProfile;
jest.mock("@/utils/hooks/useVendorData", () => ({
  useVendorProfile: () => mockProfile,
}));

jest.mock("@/app/vendor/utils/vendorTransformers", () => ({
  transformBackendToFrontend: (vendor) => vendor,
}));

const mockValidate = jest.fn();
const mockValidateField = jest.fn();
jest.mock("@/utils/validate/vendorValidate", () => ({
  vendorRegistrationValidate: (...args) => mockValidate(...args),
  validateVendorField: (...args) => mockValidateField(...args),
  hasValidationErrors: (errors) => Object.values(errors).some(Boolean),
}));

jest.mock("@/components/common/toast/toastAlert", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), success: jest.fn() },
}));

const mockCompress = jest.fn();
jest.mock("@/utils/helper/compressImage", () => ({
  compressImage: (...args) => mockCompress(...args),
}));

import toastAlert from "@/components/common/toast/toastAlert";
import { useVendorFormHandler } from "@/components/vendorUI/handlers/useVendorFormHandler";

const setup = (props = {}) =>
  renderHook(() =>
    useVendorFormHandler({
      vendorId: null,
      userId: "user-1",
      onSuccess: jest.fn(),
      ...props,
    }),
  );
const type = (result, name, value) =>
  act(() => {
    result.current.handleChange({ target: { name, value } });
  });

const verifyIdentity = (result, over = {}) =>
  act(() => {
    result.current.handleVninVerified({
      isIdentityVerified: true,
      firstName: "Ada",
      middleName: "Chioma",
      lastName: "Obi",
      proof: "vnin-proof",
      last4: "10YZ",
      vnin: "AB012345678910YZ",
      ...over,
    });
  });
const submit = (result) =>
  act(async () => {
    await result.current.handleSubmit();
  });
const pickImage = (result, file) =>
  act(async () => {
    await result.current.handleImageChange({
      target: { files: file ? [file] : [] },
    });
  });
const logo = () => new File(["x"], "logo.jpg", { type: "image/jpeg" });

beforeEach(() => {
  jest.clearAllMocks();
  mockProfile = {
    data: undefined,
    isLoading: false,
    isSuccess: false,
    error: null,
  };
  mockSubmit.mockReset();
  mockSubmit.mockResolvedValue(undefined);
  mockValidate.mockReset();
  mockValidate.mockReturnValue({});
  mockValidateField.mockReset();
  mockValidateField.mockReturnValue("");
  mockCompress.mockReset();
  mockCompress.mockImplementation(async (file) => file);
});

describe("identity verification result", () => {
  it("ignores an incomplete verification and never locks the form", () => {
    const { result } = setup();
    type(result, "firstName", "Typed");
    verifyIdentity(result, { proof: "" });
    expect(result.current.formData).toMatchObject({
      isIdentityVerified: false,
      vninProof: "",
      firstName: "Typed",
    });
  });

  it("a failed verification clears an earlier one", () => {
    const { result } = setup();
    type(result, "vnin", "AB012345678910YZ");
    verifyIdentity(result);
    expect(result.current.formData.isIdentityVerified).toBe(true);
    verifyIdentity(result, { isIdentityVerified: false });
    expect(result.current.formData).toMatchObject({
      isIdentityVerified: false,
      verifiedVnin: "",
      vninProof: "",
      vninLast4: "",
    });
  });

  it("a complete verification overrides typed names and stores the proof", () => {
    const { result } = setup();
    type(result, "firstName", "Typed");
    verifyIdentity(result);
    expect(result.current.formData).toMatchObject({
      firstName: "Ada",
      middleName: "Chioma",
      lastName: "Obi",
      isIdentityVerified: true,
      verifiedVnin: "AB012345678910YZ",
      vninProof: "vnin-proof",
      vninLast4: "10YZ",
    });
  });

  it("strips separators from the verified vNIN", () => {
    const { result } = setup();
    verifyIdentity(result, { vnin: "ab-012345678910-yz" });
    expect(result.current.formData.verifiedVnin).toBe("ab012345678910yz");
  });

  it("clears the vNIN and name errors", () => {
    mockValidateField.mockReturnValue("Required");
    const { result } = setup();
    type(result, "firstName", "");
    expect(result.current.formErrors.firstName).toBe("Required");
    verifyIdentity(result);
    expect(result.current.formErrors.firstName).toBeUndefined();
  });
});

describe("locked fields", () => {
  it("keeps the names locked after identity verification", () => {
    const { result } = setup();
    verifyIdentity(result);
    type(result, "firstName", "Hacker");
    expect(result.current.formData.firstName).toBe("Ada");
  });

  it("keeps the business name locked after CAC verification and stores the proof", () => {
    const { result } = setup();
    act(() =>
      result.current.handleCacVerified(
        "ADA FOODS LIMITED",
        "RC-1234567",
        "cac-proof",
      ),
    );
    type(result, "name", "Other");
    expect(result.current.formData).toMatchObject({
      name: "ADA FOODS LIMITED",
      isBusinessVerified: true,
      cacProof: "cac-proof",
      verifiedCacNumber: "RC1234567",
    });
  });

  it("works without a proof", () => {
    const { result } = setup();
    act(() => result.current.handleCacVerified("X LTD", "RC1234567"));
    expect(result.current.formData.cacProof).toBe("");
  });
});

describe("submit in create mode", () => {
  it("waits while the session is loading", async () => {
    const { result } = setup({ userId: null });
    await submit(result);
    expect(toastAlert.warn).toHaveBeenCalled();
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("requires identity verification", async () => {
    const { result } = setup();
    await submit(result);
    expect(result.current.formErrors.vnin).toBe(
      "Identity verification is mandatory.",
    );
    expect(toastAlert.error).toHaveBeenCalledWith(
      "Please fix the errors on the form.",
    );
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("refuses a vNIN edited after verification", async () => {
    const { result } = setup();
    type(result, "vnin", "AB012345678910YZ");
    verifyIdentity(result);
    type(result, "vnin", "AB012345678910ZZ");
    await submit(result);
    expect(result.current.formErrors.vnin).toBe(
      "vNIN mismatch. Please re-verify your identity.",
    );
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("accepts the same vNIN typed with separators", async () => {
    const { result } = setup();
    type(result, "vnin", "AB-012345678910-YZ");
    verifyIdentity(result);
    await submit(result);
    expect(mockSubmit).toHaveBeenCalledTimes(1);
  });

  it("treats the vNIN as case-insensitive", async () => {
    const { result } = setup();
    type(result, "vnin", "ab012345678910yz");
    verifyIdentity(result);
    await submit(result);
    expect(mockSubmit).toHaveBeenCalledTimes(1);
  });

  it("sends the sanitized payload with both proofs and the image", async () => {
    const file = logo();
    const { result } = setup();
    [
      ["name", "Ada Kitchen"],
      ["category", "planner"],
      ["state", "Lagos"],
      ["city", "Ikeja"],
      ["minPrice", "50000"],
      ["phoneNumber", "08012345678"],
      ["cacNumber", "RC-1234567"],
      ["vnin", "AB-012345678910-YZ"],
    ].forEach(([n, v]) => type(result, n, v));
    verifyIdentity(result);
    act(() =>
      result.current.handleCacVerified(
        "ADA FOODS LIMITED",
        "RC-1234567",
        "cac-proof",
      ),
    );
    await pickImage(result, file);
    await submit(result);

    expect(mockSubmit).toHaveBeenCalledTimes(1);
    const [payload, image] = mockSubmit.mock.calls[0];
    expect(payload).toMatchObject({
      ownerId: "user-1",
      name: "ADA FOODS LIMITED",
      firstName: "Ada",
      middleName: "Chioma",
      lastName: "Obi",
      vnin: "AB012345678910YZ",
      verifiedVnin: "AB012345678910YZ",
      vninProof: "vnin-proof",
      vninLast4: "10YZ",
      cacNumber: "RC1234567",
      cacProof: "cac-proof",
      category: "planner",
      state: "Lagos",
    });
    expect(image).toBe(file);
    expect(mockValidate).toHaveBeenLastCalledWith(
      expect.objectContaining({ imageURL: file }),
      false,
    );
  });

    it("shows the message of a failed submission", async () => {
      mockSubmit.mockRejectedValue(new Error("Boom"));
      const { result } = setup();
      type(result, "vnin", "AB012345678910YZ");
      verifyIdentity(result);
      await submit(result);
      expect(mockSubmit).toHaveBeenCalledTimes(1);
      expect(toastAlert.error).toHaveBeenCalledWith("Boom");
    });
});

describe("edit mode", () => {
  const profile = {
    name: "Ada Kitchen",
    category: "planner",
    state: "Lagos",
    city: "Ikeja",
    minPrice: "50000",
    phoneNumber: "08012345678",
    imageURL: "https://img.example/a.jpg",
    description: "d",
    cacNumber: "RC1234567",
    verifiedCacNumber: "RC1234567",
    isBusinessVerified: true,
    firstName: "Ada",
    middleName: "",
    lastName: "Obi",
    vnin: "******10YZ",
    isIdentityVerified: true,
    verifiedVnin: "",
    vninProof: "",
    vninLast4: "10YZ",
    cacProof: "",
  };

  it("loads the saved profile, and does not demand a new verification", async () => {
    mockProfile = {
      data: profile,
      isLoading: false,
      isSuccess: true,
      error: null,
    };
    const { result } = setup({ vendorId: "v-1" });
    expect(result.current.isEditMode).toBe(true);
    expect(result.current.formData.name).toBe("Ada Kitchen");

    await submit(result);
    expect(result.current.formErrors.vnin).toBeUndefined();
    expect(mockSubmit).toHaveBeenCalledTimes(1);
    const [payload] = mockSubmit.mock.calls[0];
    expect(payload.vnin).toBe("******10YZ");
    expect(payload.cacNumber).toBe("RC1234567");
    expect(mockValidate).toHaveBeenLastCalledWith(expect.anything(), true);
  });

  it("keeps the data after a successful save", () => {
    mockProfile = {
      data: profile,
      isLoading: false,
      isSuccess: true,
      error: null,
    };
    const onSuccess = jest.fn();
    const { result } = setup({ vendorId: "v-1", onSuccess });
    act(() => mockSuccessCallback());
    expect(result.current.formData.name).toBe("Ada Kitchen");
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });
});

describe("success in create mode", () => {
  it("clears the form and calls onSuccess", () => {
    const onSuccess = jest.fn();
    const { result } = setup({ onSuccess });
    type(result, "name", "Ada Kitchen");
    act(() => mockSuccessCallback());
    expect(result.current.formData.name).toBe("");
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });
});

describe("images", () => {
  it("keeps the compressed file and drops any saved URL", async () => {
    const file = logo();
    const { result } = setup();
    await pickImage(result, file);
    expect(result.current.imageFile).toBe(file);
    expect(result.current.formData.imageURL).toBe("");
  });

  it("Remove clears the pending file", async () => {
    const { result } = setup();
    await pickImage(result, logo());
    await pickImage(result, null);
    expect(result.current.imageFile).toBeNull();
  });

  it("refuses a file that is still over 5MB after compression", async () => {
    mockCompress.mockResolvedValue({ size: 6 * 1024 * 1024 });
    const { result } = setup();
    await pickImage(result, logo());
    expect(toastAlert.error).toHaveBeenCalled();
    expect(result.current.imageFile).toBeNull();
  });
});

describe("isFormValid", () => {
  it("needs the required fields, names, an image and no errors", async () => {
    const { result } = setup();
    expect(result.current.isFormValid).toBe(false);
    [
      ["name", "Ada Kitchen"],
      ["category", "planner"],
      ["state", "Lagos"],
      ["minPrice", "50000"],
      ["phoneNumber", "08012345678"],
      ["firstName", "Ada"],
      ["lastName", "Obi"],
    ].forEach(([n, v]) => type(result, n, v));
    expect(result.current.isFormValid).toBe(false); // no image yet
    await pickImage(result, logo());
    expect(result.current.isFormValid).toBe(true);
    mockValidateField.mockReturnValue("Invalid phone");
    type(result, "phoneNumber", "123");
    expect(result.current.isFormValid).toBe(false);
  });
});