import mongoose from "mongoose";

const otpSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      trim: true,
      lowercase: true,
    },

    countryCode: {
      type: String,
      default: "+91",
      trim: true,
    },

    phone: {
      type: String,
      trim: true,
    },

    otp: {
      type: String,
      required: true,
      trim: true,
    },

    type: {
      type: String,
      default: "USER",
      trim: true,
    },

    purpose: {
      type: String,
      trim: true,
    },

    // OTP automatically expires after 10 minutes.
    // This matches the frontend OTP countdown.
    createdAt: {
      type: Date,
      default: Date.now,
      expires: 600,
    },

    // Used by email OTP validation.
    expiresAt: {
      type: Date,
    },
  },
  {
    timestamps: false,
  }
);

const Otp = mongoose.model("Otp", otpSchema);

export default Otp;