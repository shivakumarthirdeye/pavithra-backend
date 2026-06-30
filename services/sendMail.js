import axios from "axios";
import CustomError from "../utils/customError.js";
import dotenv from "dotenv";
dotenv.config();


export const sendEmail = async ({ to, subject, html }) => {
  try {
    const response = await axios.post("https://api.smtp2go.com/v3/email/send",
      {
        api_key: process.env.SMTP2GO_API_KEY,
        sender: "info@pavithrajewels.com",
        to: [to],
        subject,
        html_body: html,
      },
      {
        headers: { "Content-Type": "application/json" },
      }
    );
    console.log("Email sent:", response.data);
    return true;
  } catch (error) {
    if (error.response) {
      console.error("SMTP2GO response error data:", error.response.data);
    } else if (error.request) {
      console.error("No response received:", error.request);
    } else {
      console.error("Error setting up request:", error.message);
    }
    throw new CustomError("Failed to send email", 500);
  }
};
