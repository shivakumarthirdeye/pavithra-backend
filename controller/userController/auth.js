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
// Keyed in E.164 format (+91XXXXXXXXXX) to match toE164() below.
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

const normalizePhone = (phone) => {
  if (!phone) return "";

  const digits = String(phone).replace(/\D/g, "");

  if (digits.length === 10) {
    return `+91${digits}`;
  }

  if (digits.length === 12 && digits.startsWith("91")) {
    return `+${digits}`;
  }

  if (digits.length === 11 && digits.startsWith("0")) {
    return `+91${digits.slice(1)}`;
  }

  return `+${digits}`;
};

// Converts whatever shape of Indian number we were given into the
// E.164 format AWS SNS requires (+91XXXXXXXXXX). DB storage and all
// lookups keep using the bare normalizedPhone as before — this
// conversion happens only right before the number touches SNS or
// the test-number map.
//
// Different clients normalize differently before this ever reaches
// the backend:
//   - mobile app strips the country code entirely -> "9876543210" (10 digits)
//   - web app strips only non-digits, country code stays -> "919876543210" (12 digits)
//   - some inputs may keep a leading trunk "0" -> "09876543210" (11 digits)
// This handles all three rather than assuming one shape.
const toE164 = (rawPhone) => {
  if (!rawPhone) return "";

  const digits = String(rawPhone).replace(/\D/g, "");

  if (digits.length === 10) {
    // Bare 10-digit Indian number (e.g. from the mobile app)
    return `+91${digits}`;
  }

  if (digits.length === 12 && digits.startsWith("91")) {
    // Country code present but no '+' (e.g. from the web app)
    return `+${digits}`;
  }

  if (digits.length === 11 && digits.startsWith("0")) {
    // Leading trunk-prefix 0
    return `+91${digits.slice(1)}`;
  }

  // Fallback — assume digits already include a country code
  return `+${digits}`;
};

// Generates OTP, applying test-number override if applicable.
// Returns { otp, isTest }.
const generatePhoneOtp = (normalizedPhone) => {
  let otp = otpGenerator.generate(6, {
    digits: true,
    lowerCaseAlphabets: false,
    upperCaseAlphabets: false,
    specialChars: false,
  });

  const e164 = toE164(normalizedPhone);
  const isTest = Boolean(TEST_PHONE_NUMBERS[e164]);

  if (isTest) {
    otp = TEST_PHONE_NUMBERS[e164];
    console.log("[TEST MODE] Using fixed OTP for:", normalizedPhone);
  }

  return { otp, isTest };
};

// Sends OTP via SNS unless it's a test number (skips real SMS + cost).
// Converts to E.164 right before calling SNS. Returns true/false so
// callers can decide whether to surface a failure to the client.
const sendPhoneOtp = async (normalizedPhone, otp, isTest) => {
  console.log("========== PHONE OTP SEND ==========");
  console.log("Phone:", normalizedPhone);
  console.log("OTP:", otp);
  console.log("Test mode:", isTest);

  if (isTest) {
    console.log("[TEST MODE] SNS skipped for:", normalizedPhone);
    console.log("[TEST MODE] Use OTP:", otp);
    console.log("====================================");
    return true;
  }

  try {
    const sent = await publishOtpIN(normalizedPhone, otp);

    if (sent) {
      console.log("[SMS SEND SUCCESS] SNS accepted OTP for:", normalizedPhone);
    } else {
      console.log("[SMS SEND FAILED] SNS did not send OTP for:", normalizedPhone);
    }

    console.log("====================================");

    return sent;
  } catch (error) {
    console.error("[SMS SEND ERROR]:", error);
    console.log("====================================");

    return false;
  }
};

// ============================================================
// REGISTER
// POST /register
// ============================================================

export const register = async (req, res, next) => {
  try {
    const {
      firstName,
      lastName,
      phone,
      email,
      countryCode,
    } = req.body;

    console.log("[REGISTER] Request received:", {
      firstName,
      lastName,
      phone,
      email,
      countryCode,
    });

    // ----------------------------------------------------------
    // Validate required fields
    // ----------------------------------------------------------

    if (!firstName || !phone || !email) {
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

    const normalizedEmail = normalizeEmail(email);
    const normalizedPhone = normalizePhone(phone);

    if (!normalizedEmail) {
      return next(
        new CustomError("Email is required", 400)
      );
    }

    if (!normalizedPhone) {
      return next(
        new CustomError("Phone number is required", 400)
      );
    }

    // ----------------------------------------------------------
    // CHECK 1:
    // Does verified user already exist with this email?
    // ----------------------------------------------------------

    const existingUserByEmail = await User.findOne({
      email: normalizedEmail,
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
    // Does verified user already exist with this phone?
    // ----------------------------------------------------------

    const existingUserByPhone = await User.findOne({
      phone: normalizedPhone,
    });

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

      firstName: firstName.trim(),

      lastName:
        typeof lastName === "string"
          ? lastName.trim()
          : "",

      phone: normalizedPhone,

      email: normalizedEmail,

      countryCode:
        countryCode || "+91",
    };

    // ----------------------------------------------------------
    // Save/update pending registration
    //
    // Important:
    // If the user started signup but did not verify OTP,
    // we update the same pending registration instead of
    // creating multiple pending records.
    // ----------------------------------------------------------

    await notVerfied.findOneAndUpdate(
      {
        email: normalizedEmail,
      },
      {
        $set: registrationData,
      },
      {
        upsert: true,
        new: true,
      }
    );

    // ----------------------------------------------------------
    // Delete old signup OTPs for this phone
    // ----------------------------------------------------------

    await Otp.deleteMany({
      phone: normalizedPhone,
      type: "USER",
      purpose: "SIGNUP",
    });

    // ----------------------------------------------------------
    // Generate new OTP (test override applied if applicable)
    // ----------------------------------------------------------

    const { otp: otpPhone, isTest } = generatePhoneOtp(normalizedPhone);

    console.log(
      "[REGISTER] OTP generated for:",
      normalizedPhone
    );

    // ----------------------------------------------------------
    // Store OTP
    // ----------------------------------------------------------

    await Otp.create({
      phone: normalizedPhone,
      type: "USER",
      purpose: "SIGNUP",
      otp: otpPhone,
    });

    // ----------------------------------------------------------
    // Send OTP
    // ----------------------------------------------------------

    const sent = await sendPhoneOtp(normalizedPhone, otpPhone, isTest);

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
        message: "OTP sent successfully",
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

    const isValid = await verifyOtp(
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
        email: normalizedEmail,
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
        email: normalizedEmail,
      });

    if (existingUser) {
      await notVerfied.findOneAndDelete({
        email: normalizedEmail,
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
      await User.create(userData);

    // ----------------------------------------------------------
    // Delete temporary registration
    // ----------------------------------------------------------

    await notVerfied.findOneAndDelete({
      email: normalizedEmail,
    });

    // ----------------------------------------------------------
    // JWT
    // ----------------------------------------------------------

    const payload = {
      _id: user._id,
      firstName: user.firstName,
      email: user.email,
    };

    const token =
      JwtService.sign(payload);

    // ----------------------------------------------------------
    // Admin notification
    // ----------------------------------------------------------

    const notification =
      await Notification.create({
        title: "New user registered",
        receiver: "admin",
        userId: user._id,
      });

    await broadcast({
      type: "admin-notification",
      data: notification,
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
  } = req.body;

  console.log(
    "[VERIFY SIGNUP PHONE OTP]",
    {
      phone,
      otp,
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
      normalizePhone(phone);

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
        phone: normalizedPhone,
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

    // ----------------------------------------------------------
    // CHECK EMAIL AGAIN
    // ----------------------------------------------------------

    const existingUserByEmail =
      await User.findOne({
        email: normalizedEmail,
      });

    if (existingUserByEmail) {
      await notVerfied.findOneAndDelete({
        phone: normalizedPhone,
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
        phone: normalizedPhone,
      });

    if (existingUserByPhone) {
      await notVerfied.findOneAndDelete({
        phone: normalizedPhone,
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
      await User.create(userData);

    // ----------------------------------------------------------
    // Remove temporary registration
    // ----------------------------------------------------------

    await notVerfied.findOneAndDelete({
      phone: normalizedPhone,
    });

    // ----------------------------------------------------------
    // JWT
    // ----------------------------------------------------------

    const payload = {
      _id: user._id,
      firstName: user.firstName,
      phone: user.phone,
      email: user.email,
    };

    const token =
      JwtService.sign(payload);

    // ----------------------------------------------------------
    // Admin notification
    // ----------------------------------------------------------

    const notification =
      await Notification.create({
        title: "New user registered",
        receiver: "admin",
        userId: user._id,
      });

    await broadcast({
      type: "admin-notification",
      data: notification,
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
      normalizePhone(phone);

    // ----------------------------------------------------------
    // Check whether verified user already exists
    // ----------------------------------------------------------

    const existingUser =
      await User.findOne({
        phone: normalizedPhone,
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
      phone: normalizedPhone,
      type: "USER",
      purpose: "SIGNUP",
    });

    // ----------------------------------------------------------
    // Generate new OTP (test override applied if applicable)
    // ----------------------------------------------------------

    const { otp: OTP, isTest } = generatePhoneOtp(normalizedPhone);

    // ----------------------------------------------------------
    // Store OTP
    // ----------------------------------------------------------

    await Otp.create({
      phone: normalizedPhone,
      type: "USER",
      purpose: "SIGNUP",
      otp: OTP,
    });

    // ----------------------------------------------------------
    // Send OTP
    // ----------------------------------------------------------

    const sent = await sendPhoneOtp(normalizedPhone, OTP, isTest);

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
        email: normalizedEmail,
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
      isExist.status === "INACTIVE"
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
        email: normalizedEmail,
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
      user.status === "INACTIVE"
    ) {
      return next(
        new CustomError(
          "Account has been deleted. Please contact support.",
          403
        )
      );
    }

    const payload = {
      _id: user._id,
      firstName: user.firstName,
      email: user.email,
    };

    const token =
      JwtService.sign(payload);

    return sendResponse(
      res,
      200,
      {
        data: user,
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
      normalizePhone(phone);

    const phoneExist =
      await User.findOne({
        phone: normalizedPhone,
        status: "ACTIVE",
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
      phoneExist.status === "INACTIVE"
    ) {
      return next(
        new CustomError(
          "Account has been deleted. Please contact support.",
          403
        )
      );
    }

    // Generate new OTP (test override applied if applicable)
    const { otp: OTP, isTest } = generatePhoneOtp(normalizedPhone);

    await Otp.create({
      phone: normalizedPhone,
      type: "USER",
      purpose: "LOGIN",
      otp: OTP,
    });

    const sent = await sendPhoneOtp(normalizedPhone, OTP, isTest);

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
    } = req.body;

    if (!phone || !otp) {
      return next(
        new CustomError(
          "Phone number and OTP are required",
          400
        )
      );
    }

    const normalizedPhone =
      normalizePhone(phone);

    const user =
      await User.findOne({
        status: "ACTIVE",
        phone: normalizedPhone,
      });

    if (!user) {
      return next(
        new CustomError(
          "No user found",
          404
        )
      );
    }

    const otpHolder =
      await Otp.find({
        phone: normalizedPhone,
        type: "USER",
        purpose: "LOGIN",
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

    const token =
      JwtService.sign({
        _id: user._id,
        phone: user.phone,
        email: user.email,
      });

    await Otp.deleteMany({
      phone: normalizedPhone,
      type: "USER",
      purpose: "LOGIN",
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
      normalizePhone(phone);

    const phoneExist =
      await User.findOne({
        phone: normalizedPhone,
        status: "ACTIVE",
      });

    if (!phoneExist) {
      return next(
        new CustomError(
          "No account found",
          400
        )
      );
    }

    await Otp.deleteMany({
      phone: normalizedPhone,
      type: "USER",
      purpose: "LOGIN",
    });

    // Generate new OTP (test override applied if applicable)
    const { otp: OTP, isTest } = generatePhoneOtp(normalizedPhone);

    await Otp.create({
      phone: normalizedPhone,
      type: "USER",
      purpose: "LOGIN",
      otp: OTP,
    });

    const sent = await sendPhoneOtp(normalizedPhone, OTP, isTest);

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
        email: normalizedEmail,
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
      isExist.status === "INACTIVE"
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