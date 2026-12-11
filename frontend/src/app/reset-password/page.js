// frontend/src/app/reset-password/page.js

import ResetPasswordForm from "@/components/account/resetPasswordForm";

export const metadata = {
  title: "Choose a new password",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}
