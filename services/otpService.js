import crypto from "crypto";
import nodemailer from "nodemailer";

import Otp from "../models/commonModel/otpModel.js";
import { sendEmail } from "./sendMail.js";

// ============================================================
// GENERATE OTP
// ============================================================

export const generateOtp = () => {
  return crypto.randomInt(100000, 1000000).toString();
};

// ============================================================
// STORE EMAIL OTP
// ============================================================

export const storeOtp = async (email, otp) => {
  const normalizedEmail =
    typeof email === "string"
      ? email.trim().toLowerCase()
      : "";

  if (!normalizedEmail || !otp) {
    return;
  }

  const otpExpiration = new Date();
  otpExpiration.setMinutes(
    otpExpiration.getMinutes() + 10
  );

  await Otp.findOneAndUpdate(
    {
      email: normalizedEmail,
    },
    {
      $set: {
        email: normalizedEmail,
        otp: String(otp),
        expiresAt: otpExpiration,
      },
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    }
  );
};

// ============================================================
// SEND OTP VIA EMAIL
// ============================================================

export const sendOtpEmail = async (email, otp) => {
  const html = `
    <div style="font-family: 'Roboto', sans-serif; width: 100%;">
      <div
        style="
          background: #5AB2FF;
          padding: 10px 20px;
          border-radius: 3px;
          border: none;
        "
      >
        <a
          href=""
          style="
            font-size: 1.6em;
            color: white;
            text-decoration: none;
            font-weight: 600;
          "
        >
          Pavithra Jewels
        </a>
      </div>

      <p>
        Thank you for choosing Pavithra Jewels.
        Your OTP code is ${otp}.
        It is valid for 10 minutes.
      </p>

      <div
        style="
          display: flex;
          align-items: center;
          justify-content: center;
          width: 100%;
        "
      >
        <div
          style="
            background: #5AB2FF;
            color: white;
            width: fit-content;
            border-radius: 3px;
            padding: 5px 10px;
            font-size: 1.4em;
          "
        >
          ${otp}
        </div>
      </div>

      <p>Regards,</p>
      <p>Pavithra Jewels</p>
    </div>
  `;

  const subject = "Your OTP Code";

  await sendEmail({
    to: email,
    subject,
    html,
  });
};

// ============================================================
// VERIFY EMAIL OTP
// ============================================================

export const verifyOtp = async (email, otp) => {
  const normalizedEmail =
    typeof email === "string"
      ? email.trim().toLowerCase()
      : "";

  const normalizedOtp =
    typeof otp === "string"
      ? otp.trim()
      : String(otp || "").trim();

  if (!normalizedEmail || !normalizedOtp) {
    return false;
  }

  const record = await Otp.findOne({
    email: normalizedEmail,
    otp: normalizedOtp,
  });

  if (!record) {
    return false;
  }

  // Email OTP validity is 10 minutes.
  if (
    record.expiresAt &&
    new Date() > new Date(record.expiresAt)
  ) {
    await Otp.deleteOne({
      _id: record._id,
    });

    return false;
  }

  await Otp.deleteOne({
    _id: record._id,
  });

  return true;
};

// ============================================================
// VERIFY PHONE OTP
// ============================================================
//
// `phone` should already contain the country digits.
//
// Example:
//
// countryCode = "+91"
// phone       = "918008363456"
//
// or:
//
// countryCode = "+1"
// phone       = "14155551234"
//
// The OTP itself is stored against the complete normalized
// phone number, so we do not add the country code again here.
// ============================================================

export const verifyPhoneOtp = async (phone, otp) => {
  const normalizedPhone =
    typeof phone === "string"
      ? phone.replace(/\D/g, "")
      : String(phone || "").replace(/\D/g, "");

  const normalizedOtp =
    typeof otp === "string"
      ? otp.trim()
      : String(otp || "").trim();

  if (!normalizedPhone || !normalizedOtp) {
    return false;
  }

  console.log(
    "[PHONE OTP] Verifying:",
    normalizedPhone,
    normalizedOtp
  );

  const record = await Otp.findOne({
    phone: normalizedPhone,
    otp: normalizedOtp,
  });

  if (!record) {
    console.log(
      "[PHONE OTP] OTP record not found"
    );

    return false;
  }

  // Phone OTP validity is 5 minutes.
  const otpExpirationTime =
    new Date(record.createdAt).getTime() +
    5 * 60 * 1000;

  if (Date.now() > otpExpirationTime) {
    await Otp.deleteOne({
      _id: record._id,
    });

    console.log(
      "[PHONE OTP] OTP expired"
    );

    return false;
  }

  // OTP is valid. Delete only this OTP record.
  await Otp.deleteOne({
    _id: record._id,
  });

  console.log(
    "[PHONE OTP] OTP verified successfully"
  );

  return true;
};