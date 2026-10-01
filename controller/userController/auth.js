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
// TEST NUMBERS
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
// NORMALIZE COUNTRY CODE
//
// Examples:
//
// "+91"     -> "+91"
// "91"      -> "+91"
// "+ 91"    -> "+91"
// ============================================================

const normalizeCountryCode = (
  countryCode = "+91"
) => {
  const digits = String(countryCode || "+91")
    .replace(/\D/g, "");

  if (!digits) {
    return "+91";
  }

  return `+${digits}`;
};


// ============================================================
// EXTRACT LOCAL PHONE NUMBER
//
// Converts:
//
// 7795330128       -> 7795330128
// +917795330128   -> 7795330128
// 917795330128    -> 7795330128
// 07795330128     -> 7795330128
//
// For India.
// ============================================================

const extractLocalPhone = (
  phone,
  countryCode = "+91"
) => {
  if (!phone) {
    return "";
  }

  const rawPhone = String(phone).trim();

  const digits = rawPhone.replace(
    /\D/g,
    ""
  );

  if (!digits) {
    return "";
  }

  const normalizedCountryCode =
    normalizeCountryCode(countryCode);

  const countryDigits =
    normalizedCountryCode.replace(
      /\D/g,
      ""
    );

  // ----------------------------------------------------------
  // Already 10 digits
  // ----------------------------------------------------------

  if (digits.length === 10) {
    return digits;
  }

  // ----------------------------------------------------------
  // 11 digits with leading zero
  // 07795330128
  // ----------------------------------------------------------

  if (
    digits.length === 11 &&
    digits.startsWith("0")
  ) {
    return digits.substring(1);
  }

  // ----------------------------------------------------------
  // Country code + local number
  //
  // 917795330128
  // ----------------------------------------------------------

  if (
    digits.length ===
      countryDigits.length + 10 &&
    digits.startsWith(countryDigits)
  ) {
    return digits.substring(
      countryDigits.length
    );
  }

  // ----------------------------------------------------------
  // India fallback
  // ----------------------------------------------------------

  if (
    digits.length === 12 &&
    digits.startsWith("91")
  ) {
    return digits.substring(2);
  }

  // ----------------------------------------------------------
  // Fallback
  // ----------------------------------------------------------

  return digits;
};


// ============================================================
// PHONE VARIANTS
//
// Supports database records stored as:
//
// phone: "7795330128"
// phone: "07795330128"
// phone: "917795330128"
// phone: "+917795330128"
//
// And records using:
//
// countryCode: "+91"
// phone: "7795330128"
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

  const normalizedCountryCode =
    normalizeCountryCode(
      countryCode
    );

  const countryDigits =
    normalizedCountryCode.replace(
      /\D/g,
      ""
    );

  const localNumber =
    extractLocalPhone(
      rawPhone,
      normalizedCountryCode
    );

  if (!localNumber) {
    return [];
  }

  const variants = [
    // Local
    localNumber,

    // Leading zero
    `0${localNumber}`,

    // Country code without +
    `${countryDigits}${localNumber}`,

    // Country code with +
    `+${countryDigits}${localNumber}`,

    // Normalized E.164
    `${normalizedCountryCode}${localNumber}`,
  ];

  return [
    ...new Set(
      variants.filter(Boolean)
    ),
  ];
};


// ============================================================
// NORMALIZE PHONE
//
// Canonical internal format:
//
// +917795330128
//
// Used for:
//
// - OTP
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

  const normalizedCountryCode =
    normalizeCountryCode(
      countryCode
    );

  const localNumber =
    extractLocalPhone(
      phone,
      normalizedCountryCode
    );

  if (!localNumber) {
    return "";
  }

  return `${normalizedCountryCode}${localNumber}`;
};


// ============================================================
// E.164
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
// This is intentionally tolerant.
//
// It supports BOTH:
//
// A.
// {
//   countryCode: "+91",
//   phone: "7795330128"
// }
//
// B.
// {
//   phone: "+917795330128"
// }
//
// It also supports older formats.
// ============================================================

const findUserByPhone = async (
  phone,
  countryCode = "+91"
) => {
  if (!phone) {
    return null;
  }

  const normalizedCountryCode =
    normalizeCountryCode(
      countryCode
    );

  const localNumber =
    extractLocalPhone(
      phone,
      normalizedCountryCode
    );

  const variants =
    getPhoneVariants(
      phone,
      normalizedCountryCode
    );

  console.log(
    "========================================"
  );

  console.log(
    "[PHONE LOOKUP]"
  );

  console.log(
    "Incoming phone:",
    phone
  );

  console.log(
    "Incoming countryCode:",
    countryCode
  );

  console.log(
    "Normalized countryCode:",
    normalizedCountryCode
  );

  console.log(
    "Local phone:",
    localNumber
  );

  console.log(
    "Phone variants:",
    variants
  );

  console.log(
    "========================================"
  );

  // ----------------------------------------------------------
  // 1. Direct phone lookup
  //
  // Handles:
  //
  // phone: "7795330128"
  // phone: "+917795330128"
  // phone: "917795330128"
  // ----------------------------------------------------------

  let user =
    await User.findOne({
      phone: {
        $in: variants,
      },
    });

  if (user) {
    console.log(
      "[PHONE LOOKUP] FOUND BY PHONE"
    );

    console.log({
      id: user._id,
      phone: user.phone,
      countryCode: user.countryCode,
      email: user.email,
      status: user.status,
    });

    return user;
  }

  // ----------------------------------------------------------
  // 2. countryCode + local phone
  //
  // Handles:
  //
  // countryCode: "+91"
  // phone: "7795330128"
  // ----------------------------------------------------------

  if (localNumber) {
    user =
      await User.findOne({
        countryCode:
          normalizedCountryCode,

        phone:
          localNumber,
      });

    if (user) {
      console.log(
        "[PHONE LOOKUP] FOUND BY COUNTRY CODE + PHONE"
      );

      console.log({
        id: user._id,
        phone: user.phone,
        countryCode: user.countryCode,
        email: user.email,
        status: user.status,
      });

      return user;
    }
  }

  // ----------------------------------------------------------
  // 3. Search local phone independently
  // ----------------------------------------------------------

  if (localNumber) {
    user =
      await User.findOne({
        phone:
          localNumber,
      });

    if (user) {
      console.log(
        "[PHONE LOOKUP] FOUND BY LOCAL PHONE"
      );

      console.log({
        id: user._id,
        phone: user.phone,
        countryCode: user.countryCode,
        email: user.email,
        status: user.status,
      });

      return user;
    }
  }

  // ----------------------------------------------------------
  // 4. Search E.164 directly
  // ----------------------------------------------------------

  const e164Phone =
    `${normalizedCountryCode}${localNumber}`;

  if (localNumber) {
    user =
      await User.findOne({
        phone:
          e164Phone,
      });

    if (user) {
      console.log(
        "[PHONE LOOKUP] FOUND BY E.164"
      );

      console.log({
        id: user._id,
        phone: user.phone,
        countryCode: user.countryCode,
        email: user.email,
        status: user.status,
      });

      return user;
    }
  }

  // ----------------------------------------------------------
  // 5. Regex fallback
  //
  // Handles old data where phone is stored with
  // country code, spaces, etc.
  // ----------------------------------------------------------

  if (localNumber) {
    user =
      await User.findOne({
        phone: {
          $regex: `${localNumber}$`,
        },
      });

    if (user) {
      console.log(
        "[PHONE LOOKUP] FOUND BY PHONE SUFFIX"
      );

      console.log({
        id: user._id,
        phone: user.phone,
        countryCode: user.countryCode,
        email: user.email,
        status: user.status,
      });

      return user;
    }
  }

  console.log(
    "[PHONE LOOKUP] NO USER FOUND"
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
      "[TEST MODE] Fixed OTP:",
      otp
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
      "[TEST MODE] SNS skipped"
    );

    console.log(
      "[TEST MODE] OTP:",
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
        "[SMS SEND SUCCESS]:",
        normalizedPhone
      );
    } else {
      console.log(
        "[SMS SEND FAILED]:",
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
      "[REGISTER] Request:",
      req.body
    );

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

    const normalizedEmail =
      normalizeEmail(email);

    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode || "+91"
      );

    const normalizedPhone =
      normalizePhone(
        phone,
        normalizedCountryCode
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
    // Existing email
    // ----------------------------------------------------------

    const existingUserByEmail =
      await User.findOne({
        email:
          normalizedEmail,
      });

    if (existingUserByEmail) {
      return next(
        new CustomError(
          "User already exists",
          409
        )
      );
    }

    // ----------------------------------------------------------
    // Existing phone
    // ----------------------------------------------------------

    const existingUserByPhone =
      await findUserByPhone(
        phone,
        normalizedCountryCode
      );

    if (existingUserByPhone) {
      return next(
        new CustomError(
          "Phone number is already registered",
          409
        )
      );
    }

    // ----------------------------------------------------------
    // Pending registration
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
        normalizedCountryCode,
    };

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
    // Generate OTP
    // ----------------------------------------------------------

    const {
      otp: otpPhone,
      isTest,
    } =
      generatePhoneOtp(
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
    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode || "+91"
      );

    const normalizedPhone =
      normalizePhone(
        phone,
        normalizedCountryCode
      );

    const isValid =
      await verifyPhoneOtp(
        normalizedPhone,
        otp.trim(),
        "SIGNUP"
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

    const normalizedEmail =
      normalizeEmail(
        userData.email
      );

    userData.email =
      normalizedEmail;

    userData.phone =
      normalizedPhone;

    userData.countryCode =
      normalizedCountryCode;

    // ----------------------------------------------------------
    // Existing email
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
    // Existing phone
    // ----------------------------------------------------------

    const existingUserByPhone =
      await findUserByPhone(
        normalizedPhone,
        normalizedCountryCode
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
    // Remove pending registration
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
    // Notification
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
      mobile,
      countryCode,
    } = req.body;

    const incomingPhone =
      phone || mobile;

    if (!incomingPhone) {
      return next(
        new CustomError(
          "Phone number is required",
          400
        )
      );
    }

    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode || "+91"
      );

    const normalizedPhone =
      normalizePhone(
        incomingPhone,
        normalizedCountryCode
      );

    const existingUser =
      await findUserByPhone(
        incomingPhone,
        normalizedCountryCode
      );

    if (existingUser) {
      return next(
        new CustomError(
          "Phone number is already registered",
          409
        )
      );
    }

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
// Frontend can send:
//
// {
//   phone: "7795330128"
// }
//
// OR:
//
// {
//   phone: "7795330128",
//   countryCode: "+91"
// }
//
// OR:
//
// {
//   phone: "+917795330128"
// }
//
// OR:
//
// {
//   mobile: "7795330128",
//   countryCode: "+91"
// }
// ============================================================

export const loginWithPhone = async (
  req,
  res,
  next
) => {
  try {
    const {
      phone,
      mobile,
      countryCode,
    } = req.body;

    const incomingPhone =
      phone || mobile;

    const finalCountryCode =
      normalizeCountryCode(
        countryCode || "+91"
      );

    console.log(
      "========================================"
    );

    console.log(
      "[PHONE LOGIN] REQUEST"
    );

    console.log(
      "Request body:",
      req.body
    );

    console.log(
      "Phone:",
      phone
    );

    console.log(
      "Mobile:",
      mobile
    );

    console.log(
      "Country code:",
      countryCode
    );

    console.log(
      "Incoming phone:",
      incomingPhone
    );

    console.log(
      "Final country code:",
      finalCountryCode
    );

    console.log(
      "========================================"
    );

    if (!incomingPhone) {
      return next(
        new CustomError(
          "Phone number is required",
          400
        )
      );
    }

    // ----------------------------------------------------------
    // Find account
    // ----------------------------------------------------------

    const phoneExist =
      await findUserByPhone(
        incomingPhone,
        finalCountryCode
      );

    if (!phoneExist) {
      console.log(
        "[PHONE LOGIN] ❌ NO ACCOUNT FOUND"
      );

      console.log(
        "[PHONE LOGIN] Incoming:",
        incomingPhone
      );

      console.log(
        "[PHONE LOGIN] Country code:",
        finalCountryCode
      );

      console.log(
        "[PHONE LOGIN] Variants:",
        getPhoneVariants(
          incomingPhone,
          finalCountryCode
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
      "[PHONE LOGIN] ✅ USER FOUND"
    );

    console.log({
      id:
        phoneExist._id,

      phone:
        phoneExist.phone,

      countryCode:
        phoneExist.countryCode,

      email:
        phoneExist.email,

      status:
        phoneExist.status,
    });

    // ----------------------------------------------------------
    // Inactive account
    // ----------------------------------------------------------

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
    // Normalize phone for OTP
    // ----------------------------------------------------------

    const normalizedPhone =
      normalizePhone(
        incomingPhone,
        finalCountryCode
      );

    if (!normalizedPhone) {
      return next(
        new CustomError(
          "Invalid phone number",
          400
        )
      );
    }

    console.log(
      "[PHONE LOGIN] Normalized OTP phone:",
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

    console.log(
      "[PHONE LOGIN] Generated OTP:",
      OTP
    );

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
    // Store LOGIN OTP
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

    console.log(
      "[PHONE LOGIN] ✅ OTP SENT"
    );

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
      mobile,
      countryCode,
    } = req.body;

    const incomingPhone =
      phone || mobile;

    if (!incomingPhone || !otp) {
      return next(
        new CustomError(
          "Phone number and OTP are required",
          400
        )
      );
    }

    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode || "+91"
      );

    // ----------------------------------------------------------
    // Find user
    // ----------------------------------------------------------

    const user =
      await findUserByPhone(
        incomingPhone,
        normalizedCountryCode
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
    // Normalize phone exactly like login
    // ----------------------------------------------------------

    const normalizedPhone =
      normalizePhone(
        incomingPhone,
        normalizedCountryCode
      );

    if (!normalizedPhone) {
      return next(
        new CustomError(
          "Invalid phone number",
          400
        )
      );
    }

    console.log(
      "[VERIFY PHONE LOGIN]"
    );

    console.log({
      incomingPhone,
      countryCode:
        normalizedCountryCode,
      normalizedPhone,
      otp,
      userId:
        user._id,
    });

    // ----------------------------------------------------------
    // Check LOGIN OTP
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
    // Verify OTP
    // ----------------------------------------------------------

    const isValid =
      await verifyPhoneOtp(
        normalizedPhone,
        otp.trim(),
        "LOGIN"
      );

    if (!isValid) {
      console.log(
        "[PHONE LOGIN OTP] ❌ INVALID:",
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
    // JWT
    // ----------------------------------------------------------

    const token =
      JwtService.sign({
        _id:
          user._id,

        firstName:
          user.firstName,

        phone:
          user.phone,

        email:
          user.email,
      });

    // ----------------------------------------------------------
    // Cleanup OTP
    // ----------------------------------------------------------

    await Otp.deleteMany({
      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "LOGIN",
    });

    console.log(
      "[PHONE LOGIN] ✅ LOGIN SUCCESS:",
      user._id
    );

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
      mobile,
      countryCode,
    } = req.body;

    const incomingPhone =
      phone || mobile;

    if (!incomingPhone) {
      return next(
        new CustomError(
          "Phone number is required",
          400
        )
      );
    }

    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode || "+91"
      );

    const normalizedPhone =
      normalizePhone(
        incomingPhone,
        normalizedCountryCode
      );

    // ----------------------------------------------------------
    // Find user
    // ----------------------------------------------------------

    const phoneExist =
      await findUserByPhone(
        incomingPhone,
        normalizedCountryCode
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