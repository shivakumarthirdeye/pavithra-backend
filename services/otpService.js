
import crypto from "crypto";

import Otp from "../models/commonModel/otpModel.js";

<<<<<<< HEAD
import { sendEmail } from "./sendMail.js";
=======
import {sendEmail} from "./sendMail.js";
import { EMAIL_ACCENT_STYLE, EMAIL_THEME_FALLBACK, renderBrandedEmail } from "./emailBranding.js";

>>>>>>> origin/main

// ============================================================
// OTP CONFIGURATION
// ============================================================

const OTP_EXPIRATION_MINUTES = 10;

const OTP_EXPIRATION_MS =
  OTP_EXPIRATION_MINUTES * 60 * 1000;

<<<<<<< HEAD
=======
const PHONE_OTP_STATUS = {
  VERIFIED: "VERIFIED",
  EXPIRED: "EXPIRED",
  NOT_FOUND: "NOT_FOUND",
  MISSING_FIELDS: "MISSING_FIELDS",
};


const uniqueTruthy = (values) => {
  return [
    ...new Set(
      values.filter(Boolean)
    ),
  ];
};


const getPhoneLookupValues = (phone) => {
  const rawPhone =
    typeof phone === "string"
      ? phone.trim()
      : "";

  const digits =
    rawPhone.replace(/\D/g, "");

  if (!digits) {
    return rawPhone ? [rawPhone] : [];
  }

  let localPhone = "";

  if (digits.length === 10) {
    localPhone = digits;
  } else if (
    digits.length === 11 &&
    digits.startsWith("0")
  ) {
    localPhone = digits.substring(1);
  } else if (
    digits.length === 12 &&
    digits.startsWith("91")
  ) {
    localPhone = digits.substring(2);
  }

  const webPhone =
    localPhone
      ? `91${localPhone}`
      : digits;

  return uniqueTruthy([
    rawPhone,
    digits,
    localPhone,
    localPhone ? `0${localPhone}` : "",
    webPhone,
    webPhone ? `+${webPhone}` : "",
  ]);
};


const getRecordCreatedTime = (record) => {
  const createdAtTime =
    record?.createdAt
      ? new Date(record.createdAt).getTime()
      : NaN;

  if (Number.isFinite(createdAtTime)) {
    return createdAtTime;
  }

  if (
    record?._id &&
    typeof record._id.getTimestamp === "function"
  ) {
    return record._id.getTimestamp().getTime();
  }

  return Date.now();
};


const getRecordExpirationTime = (record) => {
  const expiresAtTime =
    record?.expiresAt
      ? new Date(record.expiresAt).getTime()
      : NaN;

  if (Number.isFinite(expiresAtTime)) {
    return expiresAtTime;
  }

  return (
    getRecordCreatedTime(record) +
    OTP_EXPIRATION_MS
  );
};


>>>>>>> origin/main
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
<<<<<<< HEAD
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

=======
  const html = renderBrandedEmail({
    content: `
>>>>>>> origin/main
      <p>
        Thank you for choosing Pavithra Jewels.
        Your OTP code is ${otp}.
        It is valid for 10 minutes.
      </p>

      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin: 20px auto;">
        <tr>
          <td bgcolor="${EMAIL_THEME_FALLBACK}" style="${EMAIL_ACCENT_STYLE} color: #222222; border-radius: 3px; padding: 10px 20px; font-size: 1.4em; font-weight: 600; text-align: center;">
            ${otp}
          </td>
        </tr>
      </table>

      <p>Regards,</p>
      <p>Pavithra Jewels</p>
<<<<<<< HEAD
    </div>
  `;
=======

    `,
  });
>>>>>>> origin/main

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
    Date.now() > new Date(record.expiresAt).getTime()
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
// Supports:
// +917795330128
// 917795330128
//
// Also supports legacy records using either format.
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
// Returns true only for a valid, unexpired OTP.
// Returns false for missing, incorrect, or expired OTPs.
//
// Never logs the actual OTP or full phone number.
// ============================================================

export const verifyPhoneOtp = async (
  phone,
  otp,
  purpose
) => {
<<<<<<< HEAD
  if (
    !phone ||
    otp === undefined ||
    otp === null ||
    !purpose
  ) {
    console.log(
      "[VERIFY PHONE OTP] Required verification data missing"
    );

    return false;
  }

  const submittedOtp = String(otp).trim();

  if (!/^\d{6}$/.test(submittedOtp)) {
=======
  const result =
    await verifyPhoneOtpDetailed(
      phone,
      otp,
      purpose
    );

  return result.valid;
};


export const verifyPhoneOtpDetailed = async (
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

  const otpValue =
    String(otp).trim();

  if (!phone || !otpValue || !purpose) {
    return {
      valid: false,
      status: PHONE_OTP_STATUS.MISSING_FIELDS,
    };
  }

  const phoneLookupValues =
    getPhoneLookupValues(phone);

  // ----------------------------------------------------------
  // Find latest OTP record for this phone and purpose.
  // ----------------------------------------------------------

  const record = await Otp.findOne({
    phone: {
      $in: phoneLookupValues,
    },
    type: "USER",
    purpose,
  }).sort({
    createdAt: -1,
    _id: -1,
  });

  if (!record) {
>>>>>>> origin/main
    console.log(
      "[VERIFY PHONE OTP] Invalid OTP format"
    );

    return false;
  }

  const phoneVariants = getOtpPhoneVariants(phone);

  if (phoneVariants.length === 0) {
    console.log(
      "[VERIFY PHONE OTP] Invalid phone format"
    );

    return {
      valid: false,
      status: PHONE_OTP_STATUS.NOT_FOUND,
    };
  }

  if (record.otp !== otpValue) {
    console.log(
      "[VERIFY PHONE OTP] OTP does not match latest record"
    );

    return {
      valid: false,
      status: PHONE_OTP_STATUS.NOT_FOUND,
    };
  }

  // ----------------------------------------------------------
  // Find the latest OTP record for this phone and purpose.
  //
  // Do not include the submitted OTP in this query.
  // Otherwise, an incorrect code looks like a missing record,
  // making the failure harder to diagnose.
  // ----------------------------------------------------------

  const record = await Otp.findOne({
    phone: {
      $in: phoneVariants,
    },
    type: "USER",
    purpose,
  }).sort({
    createdAt: -1,
  });

  if (!record) {
    console.log(
      "[VERIFY PHONE OTP] No matching OTP record"
    );

    return false;
  }

  // ----------------------------------------------------------
  // Validate the record creation time.
  // ----------------------------------------------------------

  const createdAtTime = new Date(
    record.createdAt
  ).getTime();

  if (!Number.isFinite(createdAtTime)) {
    console.log(
      "[VERIFY PHONE OTP] OTP record has an invalid timestamp"
    );

    await Otp.deleteOne({
      _id: record._id,
    });

    return false;
  }

  // ----------------------------------------------------------
  // Check 10-minute expiration.
  // ----------------------------------------------------------

  const otpExpirationTime =
<<<<<<< HEAD
    createdAtTime + OTP_EXPIRATION_MS;
=======
    getRecordExpirationTime(record);
>>>>>>> origin/main

  if (Date.now() >= otpExpirationTime) {
    console.log(
      "[VERIFY PHONE OTP] OTP expired"
    );

    await Otp.deleteOne({
      _id: record._id,
    });

    return {
      valid: false,
      status: PHONE_OTP_STATUS.EXPIRED,
    };
  }

  // ----------------------------------------------------------
  // Compare the submitted OTP with the saved OTP.
  //
  // Incorrect codes do not delete the valid OTP record.
  // ----------------------------------------------------------

  if (
    String(record.otp).trim() !== submittedOtp
  ) {
    console.log(
      "[VERIFY PHONE OTP] Submitted OTP does not match"
    );

    return false;
  }

  // ----------------------------------------------------------
  // OTP is valid.
  // Delete it so it cannot be reused.
  // ----------------------------------------------------------

  await Otp.deleteOne({
    _id: record._id,
  });

  console.log(
    "[VERIFY PHONE OTP] OTP verified successfully"
  );

<<<<<<< HEAD
  return true;
};

=======
  return {
    valid: true,
    status: PHONE_OTP_STATUS.VERIFIED,
  };
};


export const isPhoneOtpExpiredStatus = (status) => {
  return status === PHONE_OTP_STATUS.EXPIRED;
};
>>>>>>> origin/main
