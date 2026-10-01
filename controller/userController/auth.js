
import notVerfied from "../../models/userModels/notVerifiedSchema.js";
import User from "../../models/userModels/user_model.js";

import {
  generateOtp,
  sendOtpEmail,
  storeOtp,
  verifyOtp,
  verifyPhoneOtp,
} from "../../services/otpService.js";

import CustomError from "../../utils/customError.js";
import JwtService from "../../utils/jwtService.js";
import sendResponse from "../../utils/sendResponse.js";
import Notification from "../../models/commonModel/notification.js";
import { broadcast } from "../../config/websocket.js";
import { publishOtpIN } from "../../utils/publiseSNS.js";
import Otp from "../../models/commonModel/otpModel.js";
import otpGenerator from "otp-generator";


// ============================================================
// TEST NUMBERS — bypass real SMS delivery.
// Keyed in E.164 format (+91XXXXXXXXXX).
// ============================================================

const TEST_PHONE_NUMBERS = {};


// ============================================================
// HELPERS
// ============================================================

const normalizeEmail = (email) => {
  return typeof email === "string"
    ? email.trim().toLowerCase()
    : "";
};


// ============================================================
// PHONE VARIANTS
//
// Accepts all of these:
//
// 7795330128
// +917795330128
// 917795330128
// +91 7795330128
// 07795330128
//
// Returns all equivalent formats so MongoDB can find the user
// regardless of which format was previously stored.
// ============================================================

const getPhoneVariants = (
  phone,
  countryCode = "+91"
) => {
  if (!phone) {
    return [];
  }

  const rawPhone =
    String(phone).trim();

  const digits =
    rawPhone.replace(/\D/g, "");

  if (!digits) {
    return [];
  }

  let localNumber = "";
  let e164Number = "";

  const cleanedCountryCode =
    String(countryCode || "+91")
      .replace(/\D/g, "");

  // ----------------------------------------------------------
  // 10 digit number
  //
  // 7795330128
  // ----------------------------------------------------------

  if (digits.length === 10) {
    localNumber = digits;

    e164Number =
      `+91${localNumber}`;
  }

  // ----------------------------------------------------------
  // 11 digit number with leading 0
  //
  // 07795330128
  // ----------------------------------------------------------

  else if (
    digits.length === 11 &&
    digits.startsWith("0")
  ) {
    localNumber =
      digits.slice(1);

    e164Number =
      `+91${localNumber}`;
  }

  // ----------------------------------------------------------
  // 12 digit Indian number
  //
  // 917795330128
  // ----------------------------------------------------------

  else if (
    digits.length === 12 &&
    digits.startsWith("91")
  ) {
    localNumber =
      digits.slice(2);

    e164Number =
      `+91${localNumber}`;
  }

  // ----------------------------------------------------------
  // Other country-code formats
  // ----------------------------------------------------------

  else if (
    cleanedCountryCode &&
    digits.startsWith(
      cleanedCountryCode
    )
  ) {
    localNumber =
      digits.slice(
        cleanedCountryCode.length
      );

    e164Number =
      `+${cleanedCountryCode}${localNumber}`;
  }

  // ----------------------------------------------------------
  // Already supplied with +
  // ----------------------------------------------------------

  else if (
    rawPhone.startsWith("+")
  ) {
    e164Number =
      `+${digits}`;

    localNumber =
      digits;
  }

  // ----------------------------------------------------------
  // Fallback
  // ----------------------------------------------------------

  else {
    localNumber =
      digits;

    e164Number =
      `+${digits}`;
  }

  const variants = [
    localNumber,

    // Leading zero
    localNumber
      ? `0${localNumber}`
      : "",

    // India country code without +
    localNumber
      ? `91${localNumber}`
      : "",

    // India E.164
    localNumber
      ? `+91${localNumber}`
      : "",

    // Calculated E.164
    e164Number,
  ];

  return variants.filter(
    (value, index, array) =>
      value &&
      array.indexOf(value) === index
  );
};


// ============================================================
// NORMALIZE PHONE
//
// Internal canonical format:
//
// +917795330128
//
// This is the format used for:
// - OTP records
// - AWS SNS
// - OTP verification
// ============================================================

const normalizePhone = (
  phone,
  countryCode = "+91"
) => {
  if (!phone) {
    return "";
  }

  const rawPhone =
    String(phone).trim();

  const digits =
    rawPhone.replace(/\D/g, "");

  if (!digits) {
    return "";
  }

  const cleanedCountryCode =
    String(countryCode || "+91")
      .replace(/\D/g, "");

  // ----------------------------------------------------------
  // 10 digits
  // 7795330128
  // ----------------------------------------------------------

  if (digits.length === 10) {
    return `+91${digits}`;
  }

  // ----------------------------------------------------------
  // 11 digits with leading zero
  // 07795330128
  // ----------------------------------------------------------

  if (
    digits.length === 11 &&
    digits.startsWith("0")
  ) {
    return `+91${digits.slice(1)}`;
  }

  // ----------------------------------------------------------
  // 12 digits beginning with 91
  // 917795330128
  // ----------------------------------------------------------

  if (
    digits.length === 12 &&
    digits.startsWith("91")
  ) {
    return `+${digits}`;
  }

  // ----------------------------------------------------------
  // Number already has +
  // ----------------------------------------------------------

  if (
    rawPhone.startsWith("+")
  ) {
    return `+${digits}`;
  }

  // ----------------------------------------------------------
  // Country code supplied separately
  // ----------------------------------------------------------

  if (
    cleanedCountryCode &&
    digits.startsWith(
      cleanedCountryCode
    )
  ) {
    return `+${digits}`;
  }

  // ----------------------------------------------------------
  // Fallback
  // ----------------------------------------------------------

  return `+${digits}`;
};


// ============================================================
// CONVERT PHONE TO E.164 FOR AWS SNS
// ============================================================

const toE164 = (
  rawPhone,
  countryCode = "+91"
) => {
  return normalizePhone(
    rawPhone,
    countryCode
  );
};


// ============================================================
// FIND USER BY PHONE
//
// Supports both:
//
// 1. phone: "+917795330128"
//
// 2. countryCode: "+91"
//    phone: "7795330128"
//
// This is the main fix for the "No account found" problem.
// ============================================================

const findUserByPhone = async (
  phone,
  countryCode = "+91"
) => {
  if (!phone) {
    return null;
  }

  const variants =
    getPhoneVariants(
      phone,
      countryCode
    );

  if (!variants.length) {
    return null;
  }

  console.log(
    "[PHONE LOOKUP] Incoming:",
    phone
  );

  console.log(
    "[PHONE LOOKUP] Variants:",
    variants
  );

  // ----------------------------------------------------------
  // First check phone directly.
  //
  // Supports:
  // phone: "+917795330128"
  // phone: "917795330128"
  // phone: "7795330128"
  // ----------------------------------------------------------

  let user =
    await User.findOne({
      phone: {
        $in: variants,
      },
    });

  if (user) {
    console.log(
      "[PHONE LOOKUP] User found using phone:",
      user._id
    );

    return user;
  }

  // ----------------------------------------------------------
  // Second check countryCode + local phone.
  //
  // Supports:
  //
  // countryCode: "+91"
  // phone: "7795330128"
  // ----------------------------------------------------------

  const localNumber =
    variants.find(
      (value) =>
        /^\d{10}$/.test(value)
    );

  if (localNumber) {
    const normalizedCountryCode =
      String(
        countryCode || "+91"
      ).trim();

    user =
      await User.findOne({
        countryCode:
          normalizedCountryCode,

        phone:
          localNumber,
      });

    if (user) {
      console.log(
        "[PHONE LOOKUP] User found using countryCode + phone:",
        user._id
      );

      return user;
    }
  }

  // ----------------------------------------------------------
  // Third fallback:
  //
  // Search local number independently.
  //
  // This helps if an old account has:
  //
  // countryCode: "+91"
  // phone: "7795330128"
  //
  // but countryCode has a slightly different stored format.
  // ----------------------------------------------------------

  if (localNumber) {
    user =
      await User.findOne({
        phone:
          localNumber,
      });

    if (user) {
      console.log(
        "[PHONE LOOKUP] User found using local phone:",
        user._id
      );

      return user;
    }
  }

  console.log(
    "[PHONE LOOKUP] No user found"
  );

  return null;
};


// ============================================================
// GENERATE PHONE OTP
// ============================================================

const generatePhoneOtp = (
  normalizedPhone
) => {
  let otp =
    otpGenerator.generate(
      6,
      {
        digits: true,
        lowerCaseAlphabets: false,
        upperCaseAlphabets: false,
        specialChars: false,
      }
    );

  const e164 =
    toE164(normalizedPhone);

  const isTest =
    Boolean(
      TEST_PHONE_NUMBERS[e164]
    );

  if (isTest) {
    otp =
      TEST_PHONE_NUMBERS[e164];

    console.log(
      "[TEST MODE] Using fixed OTP for:",
      normalizedPhone
    );
  }

  return {
    otp,
    isTest,
  };
};


// ============================================================
// SEND PHONE OTP
// ============================================================

const sendPhoneOtp = async (
  normalizedPhone,
  otp,
  isTest
) => {
  console.log(
    "========== PHONE OTP SEND =========="
  );

  console.log(
    "Phone:",
    normalizedPhone
  );

  console.log(
    "OTP:",
    otp
  );

  console.log(
    "Test mode:",
    isTest
  );

  if (isTest) {
    console.log(
      "[TEST MODE] SNS skipped for:",
      normalizedPhone
    );

    console.log(
      "[TEST MODE] Use OTP:",
      otp
    );

    console.log(
      "===================================="
    );

    return true;
  }

  try {
    const sent =
      await publishOtpIN(
        normalizedPhone,
        otp
      );

    if (sent) {
      console.log(
        "[SMS SEND SUCCESS] SNS accepted OTP for:",
        normalizedPhone
      );
    } else {
      console.log(
        "[SMS SEND FAILED] SNS did not send OTP for:",
        normalizedPhone
      );
    }

    console.log(
      "===================================="
    );

    return sent;
  } catch (error) {
    console.error(
      "[SMS SEND ERROR]:",
      error
    );

    console.log(
      "===================================="
    );

    return false;
  }
};


// ============================================================
// REGISTER
// POST /register
// ============================================================

export const register = async (
  req,
  res,
  next
) => {
  try {
    const {
      firstName,
      lastName,
      phone,
      email,
      countryCode,
    } = req.body;

    console.log(
      "[REGISTER] Request received:",
      {
        firstName,
        lastName,
        phone,
        email,
        countryCode,
      }
    );

    // ----------------------------------------------------------
    // Validate required fields
    // ----------------------------------------------------------

    if (
      !firstName ||
      !phone ||
      !email
    ) {
      return next(
        new CustomError(
          "First name, phone number and email are required",
          400
        )
      );
    }

    // ----------------------------------------------------------
    // Normalize email and phone
    // ----------------------------------------------------------

    const normalizedEmail =
      normalizeEmail(email);

    const normalizedPhone =
      normalizePhone(
        phone,
        countryCode || "+91"
      );

    if (!normalizedEmail) {
      return next(
        new CustomError(
          "Email is required",
          400
        )
      );
    }

    if (!normalizedPhone) {
      return next(
        new CustomError(
          "Phone number is required",
          400
        )
      );
    }

    // ----------------------------------------------------------
    // CHECK 1: Existing email
    // ----------------------------------------------------------

    const existingUserByEmail =
      await User.findOne({
        email:
          normalizedEmail,
      });

    if (existingUserByEmail) {
      console.log(
        "[REGISTER] Duplicate email:",
        normalizedEmail
      );

      return next(
        new CustomError(
          "User already exists",
          409
        )
      );
    }

    // ----------------------------------------------------------
    // CHECK 2: Existing phone
    //
    // Now accepts every supported phone format.
    // ----------------------------------------------------------

    const existingUserByPhone =
      await findUserByPhone(
        phone,
        countryCode || "+91"
      );

    if (existingUserByPhone) {
      console.log(
        "[REGISTER] Duplicate phone:",
        normalizedPhone
      );

      return next(
        new CustomError(
          "Phone number is already registered",
          409
        )
      );
    }

    // ----------------------------------------------------------
    // Prepare temporary registration data
    // ----------------------------------------------------------

    const registrationData = {
      ...req.body,

      firstName:
        firstName.trim(),

      lastName:
        typeof lastName === "string"
          ? lastName.trim()
          : "",

      phone:
        normalizedPhone,

      email:
        normalizedEmail,

      countryCode:
        countryCode || "+91",
    };

    // ----------------------------------------------------------
    // Save/update pending registration
    // ----------------------------------------------------------

    await notVerfied.findOneAndUpdate(
      {
        email:
          normalizedEmail,
      },
      {
        $set:
          registrationData,
      },
      {
        upsert: true,
        new: true,
      }
    );

    // ----------------------------------------------------------
    // Delete old signup OTPs
    // ----------------------------------------------------------

    await Otp.deleteMany({
      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "SIGNUP",
    });

    // ----------------------------------------------------------
    // Generate new OTP
    // ----------------------------------------------------------

    const {
      otp: otpPhone,
      isTest,
    } =
      generatePhoneOtp(
        normalizedPhone
      );

    console.log(
      "[REGISTER] OTP generated for:",
      normalizedPhone
    );

    // ----------------------------------------------------------
    // Store OTP
    // ----------------------------------------------------------

    await Otp.create({
      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "SIGNUP",

      otp:
        otpPhone,
    });

    // ----------------------------------------------------------
    // Send OTP
    // ----------------------------------------------------------

    const sent =
      await sendPhoneOtp(
        normalizedPhone,
        otpPhone,
        isTest
      );

    if (!sent) {
      return next(
        new CustomError(
          "Failed to send OTP. Please try again.",
          500
        )
      );
    }

    console.log(
      "[REGISTER] OTP sent successfully"
    );

    return sendResponse(
      res,
      200,
      {
        message:
          "OTP sent successfully",
      }
    );
  } catch (err) {
    console.error(
      "[REGISTER ERROR]",
      err
    );

    if (err?.code === 11000) {
      return next(
        new CustomError(
          "User already exists",
          409
        )
      );
    }

    return next(
      new CustomError(
        err?.message ||
          "Unable to create account",
        500
      )
    );
  }
};


// ============================================================
// VERIFY EMAIL OTP REGISTRATION
// POST /verify-otp
// ============================================================

export const verifyOtpController = async (
  req,
  res,
  next
) => {
  const {
    email,
    otp,
  } = req.body;

  if (!email || !otp) {
    return next(
      new CustomError(
        "Email and OTP are required",
        400
      )
    );
  }

  try {
    const normalizedEmail =
      normalizeEmail(email);

    const isValid =
      await verifyOtp(
        normalizedEmail,
        otp.trim()
      );

    if (!isValid) {
      return next(
        new CustomError(
          "Invalid or expired OTP",
          400
        )
      );
    }

    const getUserData =
      await notVerfied.findOne({
        email:
          normalizedEmail,
      });

    if (!getUserData) {
      return next(
        new CustomError(
          "Registration details not found. Please register again.",
          404
        )
      );
    }

    const userData =
      getUserData.toObject();

    userData.email =
      normalizedEmail;

    const existingUser =
      await User.findOne({
        email:
          normalizedEmail,
      });

    if (existingUser) {
      await notVerfied.findOneAndDelete({
        email:
          normalizedEmail,
      });

      return next(
        new CustomError(
          "User already exists",
          409
        )
      );
    }

    const user =
      await User.create(
        userData
      );

    await notVerfied.findOneAndDelete({
      email:
        normalizedEmail,
    });

    const payload = {
      _id:
        user._id,

      firstName:
        user.firstName,

      email:
        user.email,
    };

    const token =
      JwtService.sign(
        payload
      );

    const notification =
      await Notification.create({
        title:
          "New user registered",

        receiver:
          "admin",

        userId:
          user._id,
      });

    await broadcast({
      type:
        "admin-notification",

      data:
        notification,
    });

    return sendResponse(
      res,
      200,
      {
        message:
          "OTP verified and account created successfully",

        user,

        token,
      }
    );
  } catch (err) {
    console.error(
      "[VERIFY EMAIL OTP ERROR]",
      err
    );

    if (err?.code === 11000) {
      return next(
        new CustomError(
          "User already exists",
          409
        )
      );
    }

    return next(
      new CustomError(
        err?.message ||
          "Unable to create account",
        500
      )
    );
  }
};


// ============================================================
// VERIFY PHONE OTP REGISTRATION
// POST /verify-phone-otp
// ============================================================

export const verifyPhoneOtpController = async (
  req,
  res,
  next
) => {
  const {
    phone,
    otp,
    countryCode,
  } = req.body;

  console.log(
    "[VERIFY SIGNUP PHONE OTP]",
    {
      phone,
      otp,
      countryCode,
    }
  );

  if (!phone || !otp) {
    return next(
      new CustomError(
        "Phone number and OTP are required",
        400
      )
    );
  }

  try {
    const normalizedPhone =
      normalizePhone(
        phone,
        countryCode || "+91"
      );

    // ----------------------------------------------------------
    // SIGNUP OTP verification
    // ----------------------------------------------------------

    const isValid =
      await verifyPhoneOtp(
        normalizedPhone,
        otp.trim(),
        "SIGNUP"
      );

    if (!isValid) {
      console.log(
        "[VERIFY SIGNUP] Invalid OTP"
      );

      return next(
        new CustomError(
          "Invalid or expired OTP",
          400
        )
      );
    }

    // ----------------------------------------------------------
    // Find pending registration
    // ----------------------------------------------------------

    const getUserData =
      await notVerfied.findOne({
        phone:
          normalizedPhone,
      });

    if (!getUserData) {
      return next(
        new CustomError(
          "Registration details not found. Please register again.",
          404
        )
      );
    }

    const userData =
      getUserData.toObject();

    // ----------------------------------------------------------
    // Normalize email
    // ----------------------------------------------------------

    const normalizedEmail =
      normalizeEmail(
        userData.email
      );

    userData.email =
      normalizedEmail;

    userData.phone =
      normalizedPhone;

    // ----------------------------------------------------------
    // CHECK EMAIL
    // ----------------------------------------------------------

    const existingUserByEmail =
      await User.findOne({
        email:
          normalizedEmail,
      });

    if (existingUserByEmail) {
      await notVerfied.findOneAndDelete({
        phone:
          normalizedPhone,
      });

      return next(
        new CustomError(
          "User already exists",
          409
        )
      );
    }

    // ----------------------------------------------------------
    // CHECK PHONE
    // ----------------------------------------------------------

    const existingUserByPhone =
      await findUserByPhone(
        normalizedPhone,
        userData.countryCode || "+91"
      );

    if (existingUserByPhone) {
      await notVerfied.findOneAndDelete({
        phone:
          normalizedPhone,
      });

      return next(
        new CustomError(
          "Phone number is already registered",
          409
        )
      );
    }

    // ----------------------------------------------------------
    // Create user
    // ----------------------------------------------------------

    const user =
      await User.create(
        userData
      );

    // ----------------------------------------------------------
    // Remove temporary registration
    // ----------------------------------------------------------

    await notVerfied.findOneAndDelete({
      phone:
        normalizedPhone,
    });

    // ----------------------------------------------------------
    // JWT
    // ----------------------------------------------------------

    const payload = {
      _id:
        user._id,

      firstName:
        user.firstName,

      phone:
        user.phone,

      email:
        user.email,
    };

    const token =
      JwtService.sign(
        payload
      );

    // ----------------------------------------------------------
    // Admin notification
    // ----------------------------------------------------------

    const notification =
      await Notification.create({
        title:
          "New user registered",

        receiver:
          "admin",

        userId:
          user._id,
      });

    await broadcast({
      type:
        "admin-notification",

      data:
        notification,
    });

    console.log(
      "[REGISTER SUCCESS]",
      user._id
    );

    return sendResponse(
      res,
      200,
      {
        message:
          "OTP verified and account created successfully",

        user,

        token,
      }
    );
  } catch (err) {
    console.error(
      "[VERIFY SIGNUP PHONE OTP ERROR]",
      err
    );

    if (err?.code === 11000) {
      return next(
        new CustomError(
          "User already exists",
          409
        )
      );
    }

    return next(
      new CustomError(
        err?.message ||
          "Unable to create account",
        500
      )
    );
  }
};


// ============================================================
// RESEND REGISTRATION OTP
// POST /resendOtpForRegistration
// ============================================================

export const resendOtpForRegistration = async (
  req,
  res,
  next
) => {
  try {
    const {
      phone,
      countryCode,
    } = req.body;

    if (!phone) {
      return next(
        new CustomError(
          "Phone number is required",
          400
        )
      );
    }

    const normalizedPhone =
      normalizePhone(
        phone,
        countryCode || "+91"
      );

    const existingUser =
      await findUserByPhone(
        phone,
        countryCode || "+91"
      );

    if (existingUser) {
      return next(
        new CustomError(
          "Phone number is already registered",
          409
        )
      );
    }

    // ----------------------------------------------------------
    // Delete old signup OTPs
    // ----------------------------------------------------------

    await Otp.deleteMany({
      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "SIGNUP",
    });

    const {
      otp: OTP,
      isTest,
    } =
      generatePhoneOtp(
        normalizedPhone
      );

    await Otp.create({
      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "SIGNUP",

      otp:
        OTP,
    });

    const sent =
      await sendPhoneOtp(
        normalizedPhone,
        OTP,
        isTest
      );

    if (!sent) {
      return next(
        new CustomError(
          "Failed to send OTP. Please try again.",
          500
        )
      );
    }

    return sendResponse(
      res,
      200,
      {
        message:
          "OTP sent successfully",
      }
    );
  } catch (error) {
    console.error(
      "[RESEND REGISTRATION OTP ERROR]",
      error
    );

    return next(
      new CustomError(
        error?.message ||
          "Unable to resend OTP",
        500
      )
    );
  }
};


// ============================================================
// EMAIL LOGIN
// POST /login
// ============================================================

export const userLogin = async (
  req,
  res,
  next
) => {
  const {
    email,
  } = req.body;

  try {
    const normalizedEmail =
      normalizeEmail(email);

    if (!normalizedEmail) {
      return next(
        new CustomError(
          "Email is required",
          400
        )
      );
    }

    const isExist =
      await User.findOne({
        email:
          normalizedEmail,
      });

    if (!isExist) {
      return next(
        new CustomError(
          "User not found",
          404
        )
      );
    }

    if (
      isExist.status ===
      "INACTIVE"
    ) {
      return next(
        new CustomError(
          "Account has been deleted. Please contact support.",
          403
        )
      );
    }

    const otp =
      generateOtp();

    await storeOtp(
      normalizedEmail,
      otp
    );

    await sendOtpEmail(
      normalizedEmail,
      otp
    );

    return sendResponse(
      res,
      200,
      {
        message:
          "OTP sent successfully",
      }
    );
  } catch (err) {
    console.error(
      "[EMAIL LOGIN ERROR]",
      err
    );

    return next(
      new CustomError(
        err?.message ||
          "Unable to login",
        500
      )
    );
  }
};


// ============================================================
// VERIFY EMAIL LOGIN OTP
// POST /verifyLogin
// ============================================================

export const verifyuserLogin = async (
  req,
  res,
  next
) => {
  const {
    email,
    otp,
  } = req.body;

  if (!email || !otp) {
    return next(
      new CustomError(
        "Email and OTP are required",
        400
      )
    );
  }

  try {
    const normalizedEmail =
      normalizeEmail(email);

    const isValid =
      await verifyOtp(
        normalizedEmail,
        otp.trim()
      );

    if (!isValid) {
      return next(
        new CustomError(
          "Invalid or expired OTP",
          400
        )
      );
    }

    const user =
      await User.findOne({
        email:
          normalizedEmail,
      });

    if (!user) {
      return next(
        new CustomError(
          "User not found",
          404
        )
      );
    }

    if (
      user.status ===
      "INACTIVE"
    ) {
      return next(
        new CustomError(
          "Account has been deleted. Please contact support.",
          403
        )
      );
    }

    const payload = {
      _id:
        user._id,

      firstName:
        user.firstName,

      email:
        user.email,
    };

    const token =
      JwtService.sign(
        payload
      );

    return sendResponse(
      res,
      200,
      {
        data:
          user,

        token,
      }
    );
  } catch (err) {
    console.error(
      "[VERIFY EMAIL LOGIN ERROR]",
      err
    );

    return next(
      new CustomError(
        err?.message ||
          "Unable to verify OTP",
        500
      )
    );
  }
};


// ============================================================
// PHONE LOGIN
// POST /loginWithPhone
//
// ACCEPTS:
//
// 7795330128
// +917795330128
// 917795330128
// +91 7795330128
// 07795330128
// ============================================================

export const loginWithPhone = async (
  req,
  res,
  next
) => {
  try {
    const {
      phone,
      countryCode,
    } = req.body;

    console.log(
      "[PHONE LOGIN] Request received:",
      {
        phone,
        countryCode,
      }
    );

    if (!phone) {
      return next(
        new CustomError(
          "Phone number is required",
          400
        )
      );
    }

    // ----------------------------------------------------------
    // Find account using ALL supported formats
    // ----------------------------------------------------------

    const phoneExist =
      await findUserByPhone(
        phone,
        countryCode || "+91"
      );

    if (!phoneExist) {
      console.log(
        "[PHONE LOGIN] No account found."
      );

      console.log(
        "[PHONE LOGIN] Accepted variants:",
        getPhoneVariants(
          phone,
          countryCode || "+91"
        )
      );

      return next(
        new CustomError(
          "No account found",
          400
        )
      );
    }

    console.log(
      "[PHONE LOGIN] User found:",
      phoneExist._id
    );

    if (
      phoneExist.status ===
      "INACTIVE"
    ) {
      return next(
        new CustomError(
          "Account has been deleted. Please contact support.",
          403
        )
      );
    }

    // ----------------------------------------------------------
    // Normalize only for OTP/SMS
    // ----------------------------------------------------------

    const normalizedPhone =
      normalizePhone(
        phone,
        countryCode || "+91"
      );

    console.log(
      "[PHONE LOGIN] Normalized phone:",
      normalizedPhone
    );

    // ----------------------------------------------------------
    // Generate LOGIN OTP
    // ----------------------------------------------------------

    const {
      otp: OTP,
      isTest,
    } =
      generatePhoneOtp(
        normalizedPhone
      );

    // ----------------------------------------------------------
    // Delete previous LOGIN OTPs
    // ----------------------------------------------------------

    await Otp.deleteMany({
      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "LOGIN",
    });

    // ----------------------------------------------------------
    // Store new LOGIN OTP
    // ----------------------------------------------------------

    await Otp.create({
      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "LOGIN",

      otp:
        OTP,
    });

    // ----------------------------------------------------------
    // Send OTP
    // ----------------------------------------------------------

    const sent =
      await sendPhoneOtp(
        normalizedPhone,
        OTP,
        isTest
      );

    if (!sent) {
      return next(
        new CustomError(
          "Failed to send OTP. Please try again.",
          500
        )
      );
    }

    return sendResponse(
      res,
      200,
      {
        message:
          "OTP sent successfully",
      }
    );
  } catch (error) {
    console.error(
      "[PHONE LOGIN ERROR]",
      error
    );

    return next(
      new CustomError(
        error?.message ||
          "Unable to login",
        500
      )
    );
  }
};


// ============================================================
// VERIFY PHONE LOGIN OTP
// POST /verifyLoginWithPhone
// ============================================================

export const verifyLoginWithPhone = async (
  req,
  res,
  next
) => {
  try {
    const {
      otp,
      phone,
      countryCode,
    } = req.body;

    if (!phone || !otp) {
      return next(
        new CustomError(
          "Phone number and OTP are required",
          400
        )
      );
    }

    // ----------------------------------------------------------
    // Find user using all supported phone formats
    // ----------------------------------------------------------

    const user =
      await findUserByPhone(
        phone,
        countryCode || "+91"
      );

    if (!user) {
      return next(
        new CustomError(
          "No user found",
          404
        )
      );
    }

    if (
      user.status ===
      "INACTIVE"
    ) {
      return next(
        new CustomError(
          "Account has been deleted. Please contact support.",
          403
        )
      );
    }

    // ----------------------------------------------------------
    // Normalize to the exact value used by OTP storage
    // ----------------------------------------------------------

    const normalizedPhone =
      normalizePhone(
        phone,
        countryCode || "+91"
      );

    // ----------------------------------------------------------
    // Check LOGIN OTP exists
    // ----------------------------------------------------------

    const otpHolder =
      await Otp.find({
        phone:
          normalizedPhone,

        type:
          "USER",

        purpose:
          "LOGIN",
      });

    if (
      otpHolder.length === 0
    ) {
      return next(
        new CustomError(
          "Oops! OTP got expired",
          400
        )
      );
    }

    // ----------------------------------------------------------
    // Verify LOGIN OTP
    // ----------------------------------------------------------

    const isValid =
      await verifyPhoneOtp(
        normalizedPhone,
        otp.trim(),
        "LOGIN"
      );

    if (!isValid) {
      console.log(
        "[PHONE LOGIN OTP] Verification failed:",
        normalizedPhone
      );

      return next(
        new CustomError(
          "Invalid or expired OTP",
          400
        )
      );
    }

    // ----------------------------------------------------------
    // Create JWT
    // ----------------------------------------------------------

    const token =
      JwtService.sign({
        _id:
          user._id,

        phone:
          user.phone,

        email:
          user.email,
      });

    // ----------------------------------------------------------
    // Cleanup LOGIN OTPs
    // ----------------------------------------------------------

    await Otp.deleteMany({
      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "LOGIN",
    });

    return sendResponse(
      res,
      200,
      {
        token,

        user,

        message:
          "Login successful",
      }
    );
  } catch (error) {
    console.error(
      "[VERIFY PHONE LOGIN ERROR]",
      error
    );

    return next(
      new CustomError(
        error?.message ||
          "Unable to verify login OTP",
        500
      )
    );
  }
};


// ============================================================
// RESEND PHONE LOGIN OTP
// POST /resendOtpForLogin
// ============================================================

export const resendOtpForLogin = async (
  req,
  res,
  next
) => {
  try {
    const {
      phone,
      countryCode,
    } = req.body;

    if (!phone) {
      return next(
        new CustomError(
          "Phone number is required",
          400
        )
      );
    }

    const normalizedPhone =
      normalizePhone(
        phone,
        countryCode || "+91"
      );

    // ----------------------------------------------------------
    // Find account using all supported formats
    // ----------------------------------------------------------

    const phoneExist =
      await findUserByPhone(
        phone,
        countryCode || "+91"
      );

    if (!phoneExist) {
      return next(
        new CustomError(
          "No account found",
          400
        )
      );
    }

    if (
      phoneExist.status ===
      "INACTIVE"
    ) {
      return next(
        new CustomError(
          "Account has been deleted. Please contact support.",
          403
        )
      );
    }

    // ----------------------------------------------------------
    // Delete old LOGIN OTP
    // ----------------------------------------------------------

    await Otp.deleteMany({
      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "LOGIN",
    });

    // ----------------------------------------------------------
    // Generate new OTP
    // ----------------------------------------------------------

    const {
      otp: OTP,
      isTest,
    } =
      generatePhoneOtp(
        normalizedPhone
      );

    // ----------------------------------------------------------
    // Store new OTP
    // ----------------------------------------------------------

    await Otp.create({
      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "LOGIN",

      otp:
        OTP,
    });

    // ----------------------------------------------------------
    // Send OTP
    // ----------------------------------------------------------

    const sent =
      await sendPhoneOtp(
        normalizedPhone,
        OTP,
        isTest
      );

    if (!sent) {
      return next(
        new CustomError(
          "Failed to send OTP. Please try again.",
          500
        )
      );
    }

    return sendResponse(
      res,
      200,
      {
        message:
          "OTP sent successfully",
      }
    );
  } catch (error) {
    console.error(
      "[RESEND PHONE LOGIN OTP ERROR]",
      error
    );

    return next(
      new CustomError(
        error?.message ||
          "Unable to resend OTP",
        500
      )
    );
  }
};


// ============================================================
// RESEND EMAIL LOGIN OTP
// POST /resendOtpForLoginWithEmail
// ============================================================

export const resendOtpForLoginWithEmail =
  async (
    req,
    res,
    next
  ) => {
    const {
      email,
    } = req.body;

    try {
      const normalizedEmail =
        normalizeEmail(email);

      if (!normalizedEmail) {
        return next(
          new CustomError(
            "Email is required",
            400
          )
        );
      }

      const isExist =
        await User.findOne({
          email:
            normalizedEmail,
        });

      if (!isExist) {
        return next(
          new CustomError(
            "User not found",
            404
          )
        );
      }

      if (
        isExist.status ===
        "INACTIVE"
      ) {
        return next(
          new CustomError(
            "Account has been deleted. Please contact support.",
            403
          )
        );
      }

      const otp =
        generateOtp();

      await storeOtp(
        normalizedEmail,
        otp
      );

      await sendOtpEmail(
        normalizedEmail,
        otp
      );

      return sendResponse(
        res,
        200,
        {
          message:
            "OTP sent successfully",
        }
      );
    } catch (err) {
      console.error(
        "[RESEND EMAIL LOGIN OTP ERROR]",
        err
      );

      return next(
        new CustomError(
          err?.message ||
            "Unable to resend OTP",
          500
        )
      );
    }
  };

