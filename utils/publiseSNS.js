// [SERVER] utils/publiseSNS.js
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import dotenv from "dotenv";
dotenv.config();

const client = new SNSClient({
  region: "ap-south-1",
  credentials: {
    accessKeyId: process.env.AWS_ACCESSKEY,
    secretAccessKey: process.env.AWS_SECRETKEY,
  },
});

// Fill only where you have a registered sender ID, e.g. AE: process.env.SMS_SENDER_AE
const SENDER_ID_BY_COUNTRY = {};

const maskPhone = (p = "") => p.slice(0, 4) + "****" + p.slice(-2);

export const publishOtp = async (phone, otp, iso) => {
  try {
    if (!phone || !phone.trim()) throw new Error("No phone number provided");

    const isIndia = iso === "IN";

    // India keeps the DLT-registered wording; other countries get generic text.
    const message = isIndia
      ? `Dear User, OTP to login on Pavithra Jewels is ${otp} - Team Pavithra Jewels`
      : `Your Pavithra Jewels verification code is ${otp}. Do not share it with anyone.`;

    const MessageAttributes = {
      "AWS.SNS.SMS.SMSType": { DataType: "String", StringValue: "Transactional" },
    };

    if (isIndia && process.env.DLT_ENTITY_ID && process.env.DLT_TEMPLATE_ID) {
      MessageAttributes["AWS.MM.SMS.EntityId"] = { DataType: "String", StringValue: process.env.DLT_ENTITY_ID };
      MessageAttributes["AWS.MM.SMS.TemplateId"] = { DataType: "String", StringValue: process.env.DLT_TEMPLATE_ID };
    }

    const senderId = isIndia ? process.env.SMS_SENDER_IN : SENDER_ID_BY_COUNTRY[iso];
    if (senderId) {
      MessageAttributes["AWS.SNS.SMS.SenderID"] = { DataType: "String", StringValue: senderId };
    }

    const data = await client.send(
      new PublishCommand({ PhoneNumber: phone, Message: message, MessageAttributes })
    );

    console.log("[SNS] accepted", { to: maskPhone(phone), iso, messageId: data.MessageId });
    return true;
  } catch (err) {
    console.error("[SNS] failed", { to: maskPhone(phone), iso, name: err.name, message: err.message });
    return false;
  }
};

// Keep the old name working so nothing else breaks.
export const publishOtpIN = (phone, otp) => publishOtp(phone, otp, "IN");