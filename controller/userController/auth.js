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
// Keys are stored in E.164 format.
// Example: +918008363456
//
// Remove this once DLT registration is approved and real
// OTP delivery works for all numbers.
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

/**
 * Normalize country code dynamically.
 *
 * Examples:
 *
 * "+91"  -> "+91"
 * "91"   -> "+91"
 * "+1"   -> "+1"
 * "1"    -> "+1"
 * "+44"  -> "+44"
 * "971"  -> "+971"
 *
 * +91 remains the fallback only when no country code
 * is supplied, preserving the existing Indian behavior.
 */
const normalizeCountryCode = (countryCode = "+91") => {
  if (!countryCode) {
    return "+91";
  }

  const digits = String(countryCode).replace(/\D/g, "");

  if (!digits) {
    return "+91";
  }

  return `+${digits}`;
};

/**
 * Normalize phone number for DATABASE STORAGE.
 *
 * Database format:
 *
 * India:
 * countryCode: "+91"
 * phone: "918008363456"
 *
 * USA:
 * countryCode: "+1"
 * phone: "14155551234"
 *
 * UK:
 * countryCode: "+44"
 * phone: "447911123456"
 *
 * UAE:
 * countryCode: "+971"
 * phone: "971501234567"
 *
 * The country code is stored separately in countryCode,
 * while phone contains the country-code digits as prefix.
 */
const normalizePhone = (
  phone,
  countryCode = "+91"
) => {
  if (!phone) {
    return "";
  }

  const normalizedCountryCode =
    normalizeCountryCode(countryCode);

  const countryDigits =
    normalizedCountryCode.replace(/\D/g, "");

  let phoneDigits =
    String(phone).replace(/\D/g, "");

  if (!phoneDigits) {
    return "";
  }

  /**
   * Remove local trunk prefix.
   *
   * Example:
   * 08008363456 -> 8008363456
   */
  if (
    phoneDigits.startsWith("0") &&
    !phoneDigits.startsWith(countryDigits)
  ) {
    phoneDigits = phoneDigits.replace(/^0+/, "");
  }

  /**
   * Phone already contains the country code.
   *
   * Example:
   *
   * +918008363456 -> 918008363456
   * 918008363456  -> 918008363456
   *
   * Do not add the country code again.
   */
  if (phoneDigits.startsWith(countryDigits)) {
    return phoneDigits;
  }

  /**
   * Local phone number.
   *
   * Example:
   *
   * phone = 8008363456
   * countryCode = +91
   *
   * result = 918008363456
   */
  return `${countryDigits}${phoneDigits}`;
};

/**
 * Converts the database phone representation into E.164
 * format required by AWS SNS.
 *
 * DATABASE:
 *
 * countryCode: "+91"
 * phone: "918008363456"
 *
 * SNS:
 *
 * "+918008363456"
 *
 * USA:
 *
 * countryCode: "+1"
 * phone: "14155551234"
 *
 * SNS:
 *
 * "+14155551234"
 */
const toE164 = (
  rawPhone,
  countryCode = "+91"
) => {
  if (!rawPhone) {
    return "";
  }

  const normalizedCountryCode =
    normalizeCountryCode(countryCode);

  const countryDigits =
    normalizedCountryCode.replace(/\D/g, "");

  let phoneDigits =
    String(rawPhone).replace(/\D/g, "");

  if (!phoneDigits) {
    return "";
  }

  /**
   * Remove local trunk prefix.
   */
  if (
    phoneDigits.startsWith("0") &&
    !phoneDigits.startsWith(countryDigits)
  ) {
    phoneDigits = phoneDigits.replace(/^0+/, "");
  }

  /**
   * Already contains country code.
   */
  if (phoneDigits.startsWith(countryDigits)) {
    return `+${phoneDigits}`;
  }

  /**
   * Local number.
   */
  return `+${countryDigits}${phoneDigits}`;
};

/**
 * Generates phone OTP.
 *
 * The test-number lookup uses E.164 format so it works
 * consistently regardless of how the phone number arrived.
 */
const generatePhoneOtp = (
  normalizedPhone,
  countryCode = "+91"
) => {
  let otp = otpGenerator.generate(6, {
    digits: true,
    lowerCaseAlphabets: false,
    upperCaseAlphabets: false,
    specialChars: false,
  });

  const e164 =
    toE164(
      normalizedPhone,
      countryCode
    );

  const isTest =
    Boolean(TEST_PHONE_NUMBERS[e164]);

  if (isTest) {
    otp =
      TEST_PHONE_NUMBERS[e164];

    console.log(
      "[TEST MODE] Using fixed OTP for:",
      e164
    );
  }

  return {
    otp,
    isTest,
  };
};

/**
 * Sends OTP through AWS SNS unless this is a test number.
 *
 * normalizedPhone is the DATABASE representation.
 * Before SNS, it is converted to E.164.
 */
const sendPhoneOtp = async (
  normalizedPhone,
  otp,
  isTest,
  countryCode = "+91"
) => {
  console.log(
    "========== PHONE OTP SEND =========="
  );

  const e164Phone =
    toE164(
      normalizedPhone,
      countryCode
    );

  console.log(
    "Country Code:",
    countryCode
  );

  console.log(
    "Stored Phone:",
    normalizedPhone
  );

  console.log(
    "SMS Phone:",
    e164Phone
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
      e164Phone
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
        e164Phone,
        otp
      );

    if (sent) {
      console.log(
        "[SMS SEND SUCCESS] SNS accepted OTP for:",
        e164Phone
      );
    } else {
      console.log(
        "[SMS SEND FAILED] SNS did not send OTP for:",
        e164Phone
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

    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode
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
    // CHECK 1:
    // Does verified user already exist with this email?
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
    // CHECK 2:
    // Does verified user already exist with this
    // country code + phone?
    // ----------------------------------------------------------

    const existingUserByPhone =
      await User.findOne({
        countryCode:
          normalizedCountryCode,

        phone:
          normalizedPhone,
      });

    if (existingUserByPhone) {
      console.log(
        "[REGISTER] Duplicate phone:",
        {
          countryCode:
            normalizedCountryCode,
          phone:
            normalizedPhone,
        }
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
        normalizedCountryCode,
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
      countryCode:
        normalizedCountryCode,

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
        normalizedPhone,
        normalizedCountryCode
      );

    console.log(
      "[REGISTER] OTP generated for:",
      {
        countryCode:
          normalizedCountryCode,
        phone:
          normalizedPhone,
      }
    );

    // ----------------------------------------------------------
    // Store OTP
    // ----------------------------------------------------------

    await Otp.create({
      countryCode:
        normalizedCountryCode,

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
        isTest,
        normalizedCountryCode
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

    // MongoDB duplicate key protection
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

    // ----------------------------------------------------------
    // Verify email OTP
    // ----------------------------------------------------------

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

    // ----------------------------------------------------------
    // Get pending registration
    // ----------------------------------------------------------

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

    // ----------------------------------------------------------
    // CHECK AGAIN BEFORE USER CREATION
    // ----------------------------------------------------------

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

    // ----------------------------------------------------------
    // Create user
    // ----------------------------------------------------------

    const user =
      await User.create(
        userData
      );

    // ----------------------------------------------------------
    // Delete temporary registration
    // ----------------------------------------------------------

    await notVerfied.findOneAndDelete({
      email:
        normalizedEmail,
    });

    // ----------------------------------------------------------
    // JWT
    // ----------------------------------------------------------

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
    // ----------------------------------------------------------
    // Normalize country code + phone
    // ----------------------------------------------------------

    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode
      );

    const normalizedPhone =
      normalizePhone(
        phone,
        normalizedCountryCode
      );

    // ----------------------------------------------------------
    // Verify OTP
    // ----------------------------------------------------------

    const isValid =
      await verifyPhoneOtp(
        normalizedPhone,
        otp.trim()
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
        countryCode:
          normalizedCountryCode,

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
    // Normalize email from pending data
    // ----------------------------------------------------------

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
    // CHECK EMAIL AGAIN
    // ----------------------------------------------------------

    const existingUserByEmail =
      await User.findOne({
        email:
          normalizedEmail,
      });

    if (existingUserByEmail) {
      await notVerfied.findOneAndDelete({
        countryCode:
          normalizedCountryCode,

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
    // CHECK PHONE AGAIN
    // ----------------------------------------------------------

    const existingUserByPhone =
      await User.findOne({
        countryCode:
          normalizedCountryCode,

        phone:
          normalizedPhone,
      });

    if (existingUserByPhone) {
      await notVerfied.findOneAndDelete({
        countryCode:
          normalizedCountryCode,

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
    // Create actual User
    // ----------------------------------------------------------

    const user =
      await User.create(
        userData
      );

    // ----------------------------------------------------------
    // Remove temporary registration
    // ----------------------------------------------------------

    await notVerfied.findOneAndDelete({
      countryCode:
        normalizedCountryCode,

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

      countryCode:
        user.countryCode,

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

    // Database-level duplicate protection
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

    // ----------------------------------------------------------
    // Normalize country code + phone
    // ----------------------------------------------------------

    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode
      );

    const normalizedPhone =
      normalizePhone(
        phone,
        normalizedCountryCode
      );

    // ----------------------------------------------------------
    // Check whether verified user already exists
    // ----------------------------------------------------------

    const existingUser =
      await User.findOne({
        countryCode:
          normalizedCountryCode,

        phone:
          normalizedPhone,
      });

    if (existingUser) {
      return next(
        new CustomError(
          "Phone number is already registered",
          409
        )
      );
    }

    // ----------------------------------------------------------
    // Delete previous signup OTPs
    // ----------------------------------------------------------

    await Otp.deleteMany({
      countryCode:
        normalizedCountryCode,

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
      otp: OTP,
      isTest,
    } =
      generatePhoneOtp(
        normalizedPhone,
        normalizedCountryCode
      );

    // ----------------------------------------------------------
    // Store OTP
    // ----------------------------------------------------------

    await Otp.create({
      countryCode:
        normalizedCountryCode,

      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "SIGNUP",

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
        isTest,
        normalizedCountryCode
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

    // Generate email OTP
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

    if (!phone) {
      return next(
        new CustomError(
          "Phone number is required",
          400
        )
      );
    }

    // ----------------------------------------------------------
    // Normalize country code + phone
    // ----------------------------------------------------------

    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode
      );

    const normalizedPhone =
      normalizePhone(
        phone,
        normalizedCountryCode
      );

    // ----------------------------------------------------------
    // Find active user
    // ----------------------------------------------------------

    const phoneExist =
      await User.findOne({
        countryCode:
          normalizedCountryCode,

        phone:
          normalizedPhone,

        status:
          "ACTIVE",
      });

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
    // Generate new OTP
    // ----------------------------------------------------------

    const {
      otp: OTP,
      isTest,
    } =
      generatePhoneOtp(
        normalizedPhone,
        normalizedCountryCode
      );

    // ----------------------------------------------------------
    // Remove previous LOGIN OTPs
    // ----------------------------------------------------------

    await Otp.deleteMany({
      countryCode:
        normalizedCountryCode,

      phone:
        normalizedPhone,

      type:
        "USER",

      purpose:
        "LOGIN",
    });

    // ----------------------------------------------------------
    // Store OTP
    // ----------------------------------------------------------

    await Otp.create({
      countryCode:
        normalizedCountryCode,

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
        isTest,
        normalizedCountryCode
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
    // Normalize country code + phone
    // ----------------------------------------------------------

    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode
      );

    const normalizedPhone =
      normalizePhone(
        phone,
        normalizedCountryCode
      );

    // ----------------------------------------------------------
    // Find active user
    // ----------------------------------------------------------

    const user =
      await User.findOne({
        status:
          "ACTIVE",

        countryCode:
          normalizedCountryCode,

        phone:
          normalizedPhone,
      });

    if (!user) {
      return next(
        new CustomError(
          "No user found",
          404
        )
      );
    }

    // ----------------------------------------------------------
    // Check OTP
    // ----------------------------------------------------------

    const otpHolder =
      await Otp.find({
        countryCode:
          normalizedCountryCode,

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
    //
    // The existing verifyPhoneOtp service is used here
    // so the current OTP behavior remains intact.
    // ----------------------------------------------------------

    const isValid =
      await verifyPhoneOtp(
        normalizedPhone,
        otp.trim()
      );

    if (!isValid) {
      console.log(
        "OTP verification failed for phone:",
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

        phone:
          user.phone,

        countryCode:
          user.countryCode,

        email:
          user.email,
      });

    // ----------------------------------------------------------
    // Delete remaining LOGIN OTPs
    // ----------------------------------------------------------

    await Otp.deleteMany({
      countryCode:
        normalizedCountryCode,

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

    // ----------------------------------------------------------
    // Normalize country code + phone
    // ----------------------------------------------------------

    const normalizedCountryCode =
      normalizeCountryCode(
        countryCode
      );

    const normalizedPhone =
      normalizePhone(
        phone,
        normalizedCountryCode
      );

    // ----------------------------------------------------------
    // Find active user
    // ----------------------------------------------------------

    const phoneExist =
      await User.findOne({
        countryCode:
          normalizedCountryCode,

        phone:
          normalizedPhone,

        status:
          "ACTIVE",
      });

    if (!phoneExist) {
      return next(
        new CustomError(
          "No account found",
          400
        )
      );
    }

    // ----------------------------------------------------------
    // Delete old LOGIN OTP
    // ----------------------------------------------------------

    await Otp.deleteMany({
      countryCode:
        normalizedCountryCode,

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
        normalizedPhone,
        normalizedCountryCode
      );

    // ----------------------------------------------------------
    // Store OTP
    // ----------------------------------------------------------

    await Otp.create({
      countryCode:
        normalizedCountryCode,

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
        isTest,
        normalizedCountryCode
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

export const resendOtpForLoginWithEmail = async (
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