/**
 * HTML & plain-text email template for mandatory registration email OTP verification.
 */
export function emailVerificationOtpEmail({ fullName, otp, expiryMinutes = 5 }) {
  const greetingName = String(fullName || '').trim() || 'there'
  const subject = 'Verify your email for FoodShare registration'

  const text = `Hi ${greetingName},

Use the 6-digit verification code below to verify your email address and continue your FoodShare registration:

${otp}

This code expires in ${expiryMinutes} minutes. Never share this code with anyone.

If you did not try to create a FoodShare account, you can safely ignore this email.

— The FoodShare Team`

  const html = `
  <div style="font-family: Poppins, Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px; color: #1F2937; background: #ffffff;">
    <div style="text-align:center; margin-bottom: 24px;">
      <span style="display:inline-flex; align-items:center; justify-content:center; width:48px; height:48px; border-radius:14px; background:#E8F5E9; font-size:22px;">🌱</span>
      <h2 style="margin: 12px 0 0; color:#2E7D32;">FoodShare</h2>
    </div>
    <p style="font-size: 15px;">Hi ${greetingName},</p>
    <p style="font-size: 14px; line-height: 1.6; color: #374151;">
      Enter the verification code below to confirm your email address and complete your registration:
    </p>
    <div style="text-align:center; margin: 28px 0;">
      <div style="display:inline-block; background:#F8FAF7; border:2px dashed #2E7D32; border-radius:16px; padding:16px 32px;">
        <span style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #2E7D32;">
          ${otp}
        </span>
      </div>
    </div>
    <p style="font-size: 13px; color:#6B7280; line-height: 1.5;">
      This code will expire in <strong>${expiryMinutes} minutes</strong>. For your security, do not share this verification code with anyone.
    </p>
    <p style="font-size: 12px; color:#9CA3AF;">
      If you did not initiate a registration on FoodShare, you can safely ignore this message.
    </p>
    <hr style="border:none; border-top:1px solid #E5E7EB; margin: 28px 0;" />
    <p style="font-size: 12px; color:#9CA3AF; text-align:center;">— The FoodShare Team</p>
  </div>`

  return { subject, text, html }
}
