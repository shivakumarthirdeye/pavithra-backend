import crypto from 'crypto';
import nodemailer from 'nodemailer';
import Otp from '../models/commonModel/otpModel.js';
import { sendEmail } from './sendMail.js';


// Function to generate a random OTP
export const generateOtp = () => {
  return crypto.randomInt(100000, 999999).toString(); // Generates a 6-digit OTP
};


export const storeOtp = async (email, otp) => {
  const otpExpiration = new Date();
  otpExpiration.setMinutes(otpExpiration.getMinutes() + 10); //otp valid for 10 minutes

  await Otp.findOneAndUpdate(
    { email },
    { otp, expiresAt: otpExpiration },
    { upsert: true, new: true }
  );
};


// Function to send OTP via email
export const sendOtpEmail = async (email, otp) => {

  const html = `
  <div style="font-family: 'Roboto', sans-serif; width: 100%;">
      <div style="background: #5AB2FF; padding: 10px 20px; border-radius: 3px; border: none">
         <a href="" style="font-size:1.6em; color: white; text-decoration:none; font-weight:600">Pavithra Jewels</a>
      </div>
      <p>Thank you for choosing Pavithra Jewels. Your OTP code is ${otp}. It is valid for 10 minutes.</p>
      <div style="display: flex; align-items: center; justify-content: center; width: 100%;">
         <div style="background: #5AB2FF; color: white; width: fit-content; border-radius: 3px; padding: 5px 10px; font-size: 1.4em;">${otp}</div>
      </div>
      <p>Regards,</p>
      <p>Pavithra Jewels</p>
  </div>`;

  const subject = 'Your OTP Code';

  await sendEmail({
    to: email,
    subject,
    html,
  });
};

// Verify the OTP
export const verifyOtp = async (email, otp) => {
  const record = await Otp.findOne({ email, otp });

  if (!record || new Date() > record.expiresAt) {
    return false;
  }

  await Otp.deleteOne({ email, otp });
  return true;
};
// Verify the OTP
export const verifyPhoneOtp = async (phone, otp) => {
  console.log(' phone, otp', phone, otp);

  // const fullPhoneNumber = `${countryCode}${phone}`; // Combine country code and phone number

  const record = await Otp.findOne({ phone, otp });

  if (!record) {
    return false; // No OTP found
  }

  // Check if OTP is expired (5 minutes timeout)
  const otpExpirationTime = new Date(record.createdAt).getTime() + 5 * 60 * 1000; // 5 min in ms
  if (Date.now() > otpExpirationTime) {
    await Otp.deleteOne({ phone, otp }); // Delete expired OTP
    return false;
  }

  // If OTP is valid, delete it
  await Otp.deleteOne({ phone, otp });
  return true;
};

