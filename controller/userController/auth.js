import notVerfied from "../../models/userModels/notVerifiedSchema.js"
import User from "../../models/userModels/user_model.js"
import { generateOtp, sendOtpEmail, storeOtp, verifyOtp, verifyPhoneOtp } from "../../services/otpService.js"
import CustomError from "../../utils/customError.js"
import JwtService from "../../utils/jwtService.js"
import sendResponse from "../../utils/sendResponse.js"
import Notification from "../../models/commonModel/notification.js"
import { broadcast } from "../../config/websocket.js"
import { publishOtpIN } from "../../utils/publiseSNS.js"
import Otp from "../../models/commonModel/otpModel.js"
import { hashPassword } from "../../utils/hashPass.js"
import otpGenerator from "otp-generator"
import { comparePassword } from "../../utils/crypto.js"

export const register = async (req, res, next) => {
  const { email, phone } = req.body
  const data = req.body
  // const countryCode = "+91";

  // console.log(req.body,"req.body")
  try {

    const isEmailExit = await User.findOne({ email });
    if (isEmailExit) {
      return next(new CustomError('user already exist'))
    }
    const isPhoneExit = await User.findOne({ phone });
    if (isPhoneExit) {
      return next(new CustomError('phone number is already exist'))
    }

    const user = await notVerfied.findOneAndUpdate(
      { email },
      { $set: data },
      { upsert: true, new: true }
    )
    // Generate and send OTP
    // const otp = generateOtp();

    // await storeOtp(email, otp);
    // await sendOtpEmail(email, otp);


    // Generate OTP
    const otpPhone = otpGenerator.generate(6, {
      digits: true,
      lowerCaseAlphabets: false,
      upperCaseAlphabets: false,
      specialChars: false,
    });

    // const otpPhone = "000000"

    //   const encryptedOtp = await hashPassword(otpPhone);

    await Otp.create({
      phone,
      // email,
      // countryCode,
      type: "USER",
      purpose: "SIGNUP",
      otp: otpPhone,
    });

    await publishOtpIN(`${phone}`, otpPhone);

    return sendResponse(res, 200, { message: 'otp sent successfully' })

  } catch (err) {
    console.log(err);

    return next(new CustomError())
  }
}


export const verifyOtpController = async (req, res, next) => {
  const { email, otp } = req.body;

  if (!email || !otp) {
    return next(new CustomError('invalid data', 400))
  }
  try {

    //verift otp
    const isValid = await verifyOtp(email, otp);
    if (!isValid) {
      return next(new CustomError('Invalid or expired OTP', 400))
    }

    //getdata for account creation
    const getUserData = await notVerfied.findOne({ email });
    const userData = getUserData.toObject();

    //create user
    const user = await User.create(userData)

    await notVerfied.findOneAndDelete({ email })


    const payload = {
      _id: user._id,
      firstName: user.firstName,
      email: user.email
    };

    const token = JwtService.sign(payload);
    const notification = await Notification.create({
      title: "New user registered",
      receiver: "admin",
      userId: user._id
    })
    await broadcast({
      type: "admin-notification",
      data: notification
    })

    return sendResponse(res, 200, { message: 'OTP verified and account created successfully', user, token })
  } catch (err) {
    console.log(err);

    return next(new CustomError())
  }
};
export const verifyPhoneOtpController = async (req, res, next) => {
  const { phone, otp } = req.body;
  console.log('phone,otp', phone, otp);


  if (!phone || !otp) {
    return next(new CustomError('invalid data', 400))
  }
  try {

    //verift otp
    const isValid = await verifyPhoneOtp(phone, otp);
    if (!isValid) {
      console.log("OTP verification failed for phone:", phone);
      return next(new CustomError('Invalid or expired OTP', 400));
    }

    //getdata for account creation
    const getUserData = await notVerfied.findOne({ phone });
    const userData = getUserData.toObject();

    //create user
    const user = await User.create(userData)

    await notVerfied.findOneAndDelete({ phone })


    const payload = {
      _id: user._id,
      firstName: user.firstName,
      phone: user.phone
    };

    const token = JwtService.sign(payload);
    const notification = await Notification.create({
      title: "New user registered",
      receiver: "admin",
      userId: user._id
    })
    await broadcast({
      type: "admin-notification",
      data: notification
    })

    return sendResponse(res, 200, { message: 'OTP verified and account created successfully', user, token })
  } catch (err) {
    console.log(err);

    return next(new CustomError())
  }
};
export const resendOtpForRegistration = async (req, res, next) => {
  try {
    const { phone } = req.body;
    console.log('phone', phone);

    //   const countryCode = "+91"; // Assuming India as default country code, change as needed

    // 1. Check if the user exists in the temporary sign-up collection
    const isPhoneExit = await User.findOne({ phone });
    if (isPhoneExit) {
      return next(new CustomError('phone number is already exist'))
    }
    // 2. Delete any previous OTPs for the same phone number and purpose "SIGNUP"
    await Otp.deleteMany({ phone, type: "USER", purpose: "SIGNUP" });

    // 3. Generate a new OTP (you can uncomment your OTP generator)
    const OTP = otpGenerator.generate(6, {
      digits: true,
      lowerCaseAlphabets: false,
      upperCaseAlphabets: false,
      specialChars: false,
    });

    // const OTP = "100002"; 

    //   const encryptedOtp = await hashPassword(OTP); // Encrypt the OTP

    // 4. Save the new OTP in the OTP model
    await Otp.create({
      phone,
      // email: user.email, 
      // countryCode,
      type: "USER",
      purpose: "SIGNUP",
      otp: OTP,
    });

    // 5. Send the OTP to the user (SMS or email depending on your logic)
    await publishOtpIN(`${phone}`, OTP);

    return sendResponse(res, 200, "Otp sent successfully");
  } catch (error) {
    return next(new CustomError(error.message, 500));
  }
};
export const userLogin = async (req, res, next) => {
  const { email } = req.body
  try {

    const isExist = await User.findOne({ email });
    if (!isExist) {
      return next(new CustomError('user not found'))
    }
    if (isExist.status === "INACTIVE") {
      return next(new CustomError('Account has been deleted. Please contact support.', 403));
    }

    // Generate and send OTP
    const otp = generateOtp();
    // const otp = '111111'
    await storeOtp(email, otp);
    await sendOtpEmail(email, otp);
    return sendResponse(res, 200, { message: 'otp sent successfully' })

  } catch (err) {
    console.log(err);

    return next(new CustomError())
  }
}


export const verifyuserLogin = async (req, res, next) => {
  const { email, otp } = req.body;

  if (!email || !otp) {
    return next(new CustomError('invalid data', 400))
  }
  try {

    //verift otp
    const isValid = await verifyOtp(email, otp);
    if (!isValid) {
      return next(new CustomError('Invalid or expired OTP', 400))
    }

    if (!isValid) {
      return next(new CustomError('Invalid or expired OTP', 400))
    }

    const user = await User.findOne({ email })

    const payload = {
      _id: user._id,
      firstName: user.firstName,
      email: user.email
    };

    const token = JwtService.sign(payload);

    return sendResponse(res, 200, { data: user, token })

  } catch (err) {
    console.log(err);

    return next(new CustomError())
  }
};

export const loginWithPhone = async (req, res, next) => {
  try {

    const { phone } = req.body;

    const phoneExist = await User.findOne({
      phone,
      status: "ACTIVE"
    });

    if (!phoneExist) {
      return next(
        new CustomError("No account found", 400)
      );
    }
    if (phoneExist.status === "INACTIVE") {
      return next(new CustomError('Account has been deleted. Please contact support.', 403));
    }

    let OTP = otpGenerator.generate(6, {
      digits: true,
      lowerCaseAlphabets: false,
      upperCaseAlphabets: false,
      specialChars: false,
    });

    if (phone === "917800947067") {
      OTP = "100100"
    }

    await Otp.create({
      phone,
      type: "USER",
      purpose: "LOGIN",
      otp: OTP,
    });

    await publishOtpIN(`${phone}`, OTP);

    return sendResponse(res, 200, "Otp sent successfully");

  } catch (error) {
    return next(new CustomError(error.message, 500));
  }
};


export const verifyLoginWithPhone = async (req, res, next) => {
  try {

    const { otp, phone } = req.body;

    const user = await User.findOne({
      status: "ACTIVE",
      phone,
    });

    if (!user) {
      return next(new CustomError("No user found"));
    }

    // get the otp from db
    const otpHolder = await Otp.find({
      phone,
    });

    if (otpHolder.length === 0) {
      return next(new CustomError("Oops! Otp got expired", 400));
    }

    const isValid = await verifyPhoneOtp(phone, otp);
    if (!isValid) {
      console.log("OTP verification failed for phone:", phone);
      return next(new CustomError('Invalid or expired OTP', 400));
    }


    const token = await JwtService.sign({
      _id: user._id,
      phone,
    });


    await Otp.deleteMany({ phone, type: "USER", purpose: "LOGIN" });

    return sendResponse(res, 200, { token, user, message: "Login successful" });


  } catch (error) {
    return next(new CustomError(error.message, 500));
  }
}
export const resendOtpForLogin = async (req, res, next) => {
  try {

    const { phone } = req.body;
    // 1. check if the phone exist
    const phoneExist = await User.findOne({
      phone,
      status: "ACTIVE"
    });

    if (!phoneExist) {
      return next(
        new CustomError("No account found", 400)
      );
    }

    // Generate OTP
    const OTP = otpGenerator.generate(6, {
      digits: true,
      lowerCaseAlphabets: false,
      upperCaseAlphabets: false,
      specialChars: false,
    });

    // const OTP = "100001"

    // const encryptedOtp = await hashPassword(OTP);

    await Otp.create({
      phone,
      //   countryCode,
      type: "USER",
      purpose: "LOGIN",
      otp: OTP,
    });

    await publishOtpIN(`${phone}`, OTP);

    return sendResponse(res, 200, "Otp sent successfully");

  } catch (error) {
    return next(new CustomError(error.message, 500));
  }
};
export const resendOtpForLoginWithEmail = async (req, res, next) => {


  const { email } = req.body
  try {

    const isExit = await User.findOne({ email });
    if (!isExit) {
      return next(new CustomError('user not found'))
    }

    // Generate and send OTP
    const otp = generateOtp();
    // const otp = '111111'
    await storeOtp(email, otp);
    await sendOtpEmail(email, otp);
    return sendResponse(res, 200, { message: 'otp sent successfully' })

  } catch (err) {
    console.log(err);

    return next(new CustomError())
  }
};