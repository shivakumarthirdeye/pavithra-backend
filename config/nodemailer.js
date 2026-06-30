
import dotenv from "dotenv"
import { createTransport } from "nodemailer";
dotenv.config();

export const transport = new createTransport({
    service: "gmail",
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
})

// module.exports =  transport