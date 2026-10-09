import crypto from "crypto";

import Otp from "../models/commonModel/otpModel.js";

import {sendEmail} from "./sendMail.js";


// ============================================================
// OTP CONFIGURATION
// ============================================================

const OTP_EXPIRATION_MINUTES = 10;

const OTP_EXPIRATION_MS =
  OTP_EXPIRATION_MINUTES * 60 * 1000;


// ============================================================
// GENERATE EMAIL OTP
// ============================================================

export const generateOtp = () => {
  return crypto.randomInt(100000, 1000000).toString();
};


// ============================================================
// STORE EMAIL OTP
// ============================================================

export const storeOtp = async (email, otp) => {
  const otpExpiration = new Date(
    Date.now() + OTP_EXPIRATION_MS
  );

  await Otp.findOneAndUpdate(
    {
      email,
    },
    {
      $set: {
        otp,
        expiresAt: otpExpiration,
        type: "USER",
        purpose: "LOGIN",
        createdAt: new Date(),
      },
    },
    {
      upsert: true,
      new: true,
    }
  );
};


// ============================================================
// SEND OTP EMAIL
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
  const record = await Otp.findOne({
    email,
    otp,
  });

  if (!record) {
    return false;
  }

  // Explicit 10-minute expiration check.
  if (
    record.expiresAt &&
    Date.now() >
      new Date(record.expiresAt).getTime()
  ) {
    await Otp.deleteOne({
      _id: record._id,
    });

    return false;
  }

  // OTP can only be used once.
  await Otp.deleteOne({
    _id: record._id,
  });

  return true;
};


// ============================================================
// PHONE VARIANTS FOR OTP LOOKUP
//
// Stored format (new):   +917795330128
// Legacy format (old):   917795330128
//
// Both are matched so OTP records created by either
// version of the code can still be verified.
// ============================================================

const getOtpPhoneVariants = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");

  if (!digits) {
    return [];
  }

  return [`+${digits}`, digits];
};


// ============================================================
// VERIFY PHONE OTP
//
// purpose:
//   SIGNUP -> registration OTP
//   LOGIN  -> phone login OTP
//
// This keeps signup and login OTPs separate.
// ============================================================

export const verifyPhoneOtp = async (
  phone,
  otp,
  purpose
) => {
  console.log(
    "[VERIFY PHONE OTP]",
    {
      phone,
      otp,
      purpose,
    }
  );

  if (!phone || !otp || !purpose) {
    return false;
  }

  const phoneVariants = getOtpPhoneVariants(phone);

  if (phoneVariants.length === 0) {
    return false;
  }

  // ----------------------------------------------------------
  // Find exact OTP record (either phone format)
  // ----------------------------------------------------------

  const record = await Otp.findOne({
    phone: {
      $in: phoneVariants,
    },
    otp,
    type: "USER",
    purpose,
  });

  if (!record) {
    console.log(
      "[VERIFY PHONE OTP] OTP record not found",
      {
        phoneVariants,
        purpose,
      }
    );

    return false;
  }

  // ----------------------------------------------------------
  // Check 10-minute expiration
  // ----------------------------------------------------------

  const otpExpirationTime =
    new Date(record.createdAt).getTime() +
    OTP_EXPIRATION_MS;

  if (
    Date.now() >
    otpExpirationTime
  ) {
    console.log(
      "[VERIFY PHONE OTP] OTP expired"
    );

    await Otp.deleteOne({
      _id: record._id,
    });

    return false;
  }

  // ----------------------------------------------------------
  // OTP is valid
  // Delete it so it cannot be reused.
  // ----------------------------------------------------------

  await Otp.deleteOne({
    _id: record._id,
  });

  console.log(
    "[VERIFY PHONE OTP] OTP verified successfully"
  );

  return true;
};