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
// TEST PHONE NUMBERS
// ============================================================

const TEST_PHONE_NUMBERS = {};


// ============================================================
// EMAIL
// ============================================================

const normalizeEmail = (email) => {
  return typeof email === "string"
    ? email.trim().toLowerCase()
    : "";
};


// ============================================================
// WEB PHONE FORMAT
//
// WEB SENDS:
//
// {
//   phone: "917795330128"
// }
//
// Backend canonical phone format:
// 917795330128
//
// AWS format:
// +917795330128
// ============================================================

const normalizeWebPhone = (phone) => {
  if (!phone) {
    return "";
  }

  let digits = String(phone)
    .trim()
    .replace(/\D/g, "");

  if (!digits) {
    return "";
  }

  // 10 digit local Indian number
  // 7795330128 -> 917795330128
  if (digits.length === 10) {
    digits = `91${digits}`;
  }

  // 11 digit with leading 0
  // 07795330128 -> 917795330128
  if (
    digits.length === 11 &&
    digits.startsWith("0")
  ) {
    digits = `91${digits.substring(1)}`;
  }

  // +91xxxxxxxxxx becomes 12 digits after removing +
  if (
    digits.length === 12 &&
    digits.startsWith("91")
  ) {
    return digits;
  }

  return "";
};


// ============================================================
// AWS / E.164 PHONE
//
// 917795330128
//        ↓
// +917795330128
// ============================================================

const toE164 = (phone) => {
  const webPhone =
    normalizeWebPhone(phone);

  if (!webPhone) {
    return "";
  }

  return `+${webPhone}`;
};


// ============================================================
// PHONE VARIANTS
//
// Supports existing DB records:
//
// 7795330128
// 07795330128
// 917795330128
// +917795330128
//
// and countryCode + phone records.
// ============================================================

const getPhoneVariants = (phone) => {
  const webPhone =
    normalizeWebPhone(phone);

  if (!webPhone) {
    return [];
  }

  const localPhone =
    webPhone.substring(2);

  return [
    ...new Set([
      localPhone,
      `0${localPhone}`,
      webPhone,
      `+${webPhone}`,
    ]),
  ];
};


// ============================================================
// FIND USER BY PHONE
// ============================================================

const findUserByPhone = async (
  phone
) => {
  const webPhone =
    normalizeWebPhone(phone);

  if (!webPhone) {
    return null;
  }

  const localPhone =
    webPhone.substring(2);

  const variants =
    getPhoneVariants(webPhone);

  console.log(
    "========================================"
  );

  console.log(
    "[PHONE LOOKUP]"
  );

  console.log(
    "Incoming:",
    phone
  );

  console.log(
    "Web phone:",
    webPhone
  );

  console.log(
    "Local phone:",
    localPhone
  );

  console.log(
    "Variants:",
    variants
  );

  console.log(
    "========================================"
  );


  // ----------------------------------------------------------
  // 1. Phone stored directly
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

    return user;
  }


  // ----------------------------------------------------------
  // 2. countryCode + local phone
  // ----------------------------------------------------------

  user =
    await User.findOne({
      countryCode: "+91",
      phone: localPhone,
    });

  if (user) {
    console.log(
      "[PHONE LOOKUP] FOUND BY COUNTRY CODE + PHONE"
    );

    return user;
  }


  // ----------------------------------------------------------
  // 3. Phone suffix fallback
  // ----------------------------------------------------------

  user =
    await User.findOne({
      phone: {
        $regex: `${localPhone}$`,
      },
    });

  if (user) {
    console.log(
      "[PHONE LOOKUP] FOUND BY PHONE SUFFIX"
    );

    return user;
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
  webPhone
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
    toE164(webPhone);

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
  webPhone,
  otp,
  isTest
) => {
  const e164 =
    toE164(webPhone);

  console.log(
    "========== PHONE OTP SEND =========="
  );

  console.log(
    "Web phone:",
    webPhone
  );

  console.log(
    "AWS phone:",
    e164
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
      "[TEST MODE] SNS SKIPPED"
    );

    return true;
  }


  try {
    const sent =
      await publishOtpIN(
        e164,
        otp
      );

    if (sent) {
      console.log(
        "[SMS SEND SUCCESS]:",
        e164
      );
    } else {
      console.log(
        "[SMS SEND FAILED]:",
        e164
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

    return false;
  }
};


// ============================================================
// REGISTER
//
// WEB:
//
// POST /user/register
//
// {
//   firstName,
//   lastName,
//   email,
//   phone: "917795330128"
// }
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

    const normalizedPhone =
      normalizeWebPhone(phone);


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
          "Invalid phone number",
          400
        )
      );
    }


    // --------------------------------------------------------
    // Existing email
    // --------------------------------------------------------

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


    // --------------------------------------------------------
    // Existing phone
    // --------------------------------------------------------

    const existingUserByPhone =
      await findUserByPhone(
        normalizedPhone
      );

    if (existingUserByPhone) {
      return next(
        new CustomError(
          "Phone number is already registered",
          409
        )
      );
    }


    // --------------------------------------------------------
    // Pending registration
    //
    // Store phone in WEB format.
    //
    // 917795330128
    // --------------------------------------------------------

    const registrationData = {
      ...req.body,

      firstName:
        firstName.trim(),

      lastName:
        typeof lastName === "string"
          ? lastName.trim()
          : "",

      email:
        normalizedEmail,

      phone:
        normalizedPhone,

      countryCode:
        "+91",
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


    // --------------------------------------------------------
    // Delete previous signup OTP
    // --------------------------------------------------------

    await Otp.deleteMany({
      $or: [
        {
          phone:
            normalizedPhone,

          type:
            "USER",

          purpose:
            "SIGNUP",
        },

        {
          phone:
            toE164(
              normalizedPhone
            ),

          type:
            "USER",

          purpose:
            "SIGNUP",
        },
      ],
    });


    // --------------------------------------------------------
    // Generate OTP
    // --------------------------------------------------------

    const {
      otp: otpPhone,
      isTest,
    } =
      generatePhoneOtp(
        normalizedPhone
      );


    // --------------------------------------------------------
    // Store OTP
    //
    // Store using WEB phone format.
    // --------------------------------------------------------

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


    // --------------------------------------------------------
    // Send OTP
    // --------------------------------------------------------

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
// POST /user/verify-otp
// ============================================================

export const verifyOtpController =
  async (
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
//
// WEB:
//
// POST /user/verify-phone-otp
//
// {
//   phone: "917795330128",
//   otp: "123456"
// }
// ============================================================

export const verifyPhoneOtpController =
  async (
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
        normalizeWebPhone(phone);


      if (!normalizedPhone) {
        return next(
          new CustomError(
            "Invalid phone number",
            400
          )
        );
      }


      // ------------------------------------------------------
      // Verify using the same phone value stored during signup
      // ------------------------------------------------------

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


      // ------------------------------------------------------
      // Pending registration
      // ------------------------------------------------------

      let getUserData =
        await notVerfied.findOne({
          phone:
            normalizedPhone,
        });


      // Existing old pending data
      if (!getUserData) {
        getUserData =
          await notVerfied.findOne({
            phone: {
              $in:
                getPhoneVariants(
                  normalizedPhone
                ),
            },
          });
      }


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
        normalizeEmail(
          userData.email
        );


      // New users are stored using
      // web-compatible phone format.
      userData.phone =
        normalizedPhone;


      userData.countryCode =
        "+91";


      // ------------------------------------------------------
      // Existing email
      // ------------------------------------------------------

      const existingUserByEmail =
        await User.findOne({
          email:
            userData.email,
        });


      if (existingUserByEmail) {
        await notVerfied.findOneAndDelete({
          _id:
            getUserData._id,
        });

        return next(
          new CustomError(
            "User already exists",
            409
          )
        );
      }


      // ------------------------------------------------------
      // Existing phone
      // ------------------------------------------------------

      const existingUserByPhone =
        await findUserByPhone(
          normalizedPhone
        );


      if (existingUserByPhone) {
        await notVerfied.findOneAndDelete({
          _id:
            getUserData._id,
        });

        return next(
          new CustomError(
            "Phone number is already registered",
            409
          )
        );
      }


      // ------------------------------------------------------
      // Create user
      // ------------------------------------------------------

      const user =
        await User.create(
          userData
        );


      // ------------------------------------------------------
      // Delete pending registration
      // ------------------------------------------------------

      await notVerfied.findOneAndDelete({
        _id:
          getUserData._id,
      });


      // ------------------------------------------------------
      // JWT
      // ------------------------------------------------------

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


      // ------------------------------------------------------
      // Notification
      // ------------------------------------------------------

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
//
// WEB:
//
// POST /user/resendOtpForRegistration
//
// {
//   phone: "917795330128"
// }
// ============================================================

export const resendOtpForRegistration =
  async (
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
        normalizeWebPhone(phone);


      if (!normalizedPhone) {
        return next(
          new CustomError(
            "Invalid phone number",
            400
          )
        );
      }


      const existingUser =
        await findUserByPhone(
          normalizedPhone
        );


      if (existingUser) {
        return next(
          new CustomError(
            "Phone number is already registered",
            409
          )
        );
      }


      // ------------------------------------------------------
      // Delete old signup OTP
      // ------------------------------------------------------

      await Otp.deleteMany({
        $or: [
          {
            phone:
              normalizedPhone,

            type:
              "USER",

            purpose:
              "SIGNUP",
          },

          {
            phone:
              toE164(
                normalizedPhone
              ),

            type:
              "USER",

            purpose:
              "SIGNUP",
          },
        ],
      });


      // ------------------------------------------------------
      // Generate
      // ------------------------------------------------------

      const {
        otp: OTP,
        isTest,
      } =
        generatePhoneOtp(
          normalizedPhone
        );


      // ------------------------------------------------------
      // Store
      // ------------------------------------------------------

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


      // ------------------------------------------------------
      // Send
      // ------------------------------------------------------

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
//
// POST /user/login
//
// {
//   email: "user@example.com"
// }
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
//
// POST /user/verifyLogin
// ============================================================

export const verifyuserLogin =
  async (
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
//
// WEB FORMAT:
//
// POST /user/loginWithPhone
//
// {
//   "phone": "917795330128"
// }
//
// No countryCode.
// No mobile.
// No + required.
//
// Backend converts to:
//
// +917795330128
//
// for AWS SNS.
// ============================================================

export const loginWithPhone =
  async (
    req,
    res,
    next
  ) => {
    try {
      const {
        phone,
      } = req.body;


      console.log(
        "========================================"
      );

      console.log(
        "[PHONE LOGIN]"
      );

      console.log(
        "Request body:",
        req.body
      );


      if (!phone) {
        return next(
          new CustomError(
            "Phone number is required",
            400
          )
        );
      }


      // ------------------------------------------------------
      // WEB PHONE
      // ------------------------------------------------------

      const normalizedPhone =
        normalizeWebPhone(phone);


      if (!normalizedPhone) {
        return next(
          new CustomError(
            "Invalid phone number",
            400
          )
        );
      }


      console.log(
        "[PHONE LOGIN] Web phone:",
        normalizedPhone
      );


      // ------------------------------------------------------
      // Find account
      // ------------------------------------------------------

      const phoneExist =
        await findUserByPhone(
          normalizedPhone
        );


      if (!phoneExist) {
        console.log(
          "[PHONE LOGIN] NO ACCOUNT FOUND"
        );

        return next(
          new CustomError(
            "No account found",
            400
          )
        );
      }


      console.log(
        "[PHONE LOGIN] USER FOUND",
        {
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
        }
      );


      // ------------------------------------------------------
      // Inactive
      // ------------------------------------------------------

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


      // ------------------------------------------------------
      // Generate LOGIN OTP
      // ------------------------------------------------------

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


      // ------------------------------------------------------
      // Delete old LOGIN OTP
      // ------------------------------------------------------

      await Otp.deleteMany({
        $or: [
          {
            phone:
              normalizedPhone,

            type:
              "USER",

            purpose:
              "LOGIN",
          },

          {
            phone:
              toE164(
                normalizedPhone
              ),

            type:
              "USER",

            purpose:
              "LOGIN",
          },
        ],
      });


      // ------------------------------------------------------
      // Store
      // ------------------------------------------------------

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


      // ------------------------------------------------------
      // Send
      // ------------------------------------------------------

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
        "[PHONE LOGIN] OTP SENT"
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
//
// WEB FORMAT:
//
// POST /user/verifyLoginWithPhone
//
// {
//   "phone": "917795330128",
//   "otp": "123456"
// }
// ============================================================

export const verifyLoginWithPhone =
  async (
    req,
    res,
    next
  ) => {
    try {
      const {
        phone,
        otp,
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
        normalizeWebPhone(phone);


      if (!normalizedPhone) {
        return next(
          new CustomError(
            "Invalid phone number",
            400
          )
        );
      }


      console.log(
        "[VERIFY PHONE LOGIN]",
        {
          phone:
            normalizedPhone,

          otpLength:
            String(otp).length,
        }
      );


      // ------------------------------------------------------
      // Find user
      // ------------------------------------------------------

      const user =
        await findUserByPhone(
          normalizedPhone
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


      // ------------------------------------------------------
      // Verify LOGIN OTP
      // ------------------------------------------------------

      const isValid =
        await verifyPhoneOtp(
          normalizedPhone,
          String(otp).trim(),
          "LOGIN"
        );


      if (!isValid) {
        console.log(
          "[PHONE LOGIN] INVALID OTP"
        );

        return next(
          new CustomError(
            "Invalid or expired OTP",
            400
          )
        );
      }


      // ------------------------------------------------------
      // JWT
      // ------------------------------------------------------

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


      console.log(
        "[PHONE LOGIN] LOGIN SUCCESS:",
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
//
// WEB:
//
// POST /user/resendOtpForLogin
//
// {
//   "phone": "917795330128"
// }
// ============================================================

export const resendOtpForLogin =
  async (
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
        normalizeWebPhone(phone);


      if (!normalizedPhone) {
        return next(
          new CustomError(
            "Invalid phone number",
            400
          )
        );
      }


      const phoneExist =
        await findUserByPhone(
          normalizedPhone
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


      // ------------------------------------------------------
      // Delete old LOGIN OTP
      // ------------------------------------------------------

      await Otp.deleteMany({
        $or: [
          {
            phone:
              normalizedPhone,

            type:
              "USER",

            purpose:
              "LOGIN",
          },

          {
            phone:
              toE164(
                normalizedPhone
              ),

            type:
              "USER",

            purpose:
              "LOGIN",
          },
        ],
      });


      // ------------------------------------------------------
      // Generate
      // ------------------------------------------------------

      const {
        otp: OTP,
        isTest,
      } =
        generatePhoneOtp(
          normalizedPhone
        );


      // ------------------------------------------------------
      // Store
      // ------------------------------------------------------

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


      // ------------------------------------------------------
      // Send
      // ------------------------------------------------------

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
//
// POST /user/resendOtpForLoginWithEmail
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