import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import dotenv from "dotenv";
dotenv.config();

const accessKeyId = process.env.AWS_ACCESSKEY;
const secretAccessKey = process.env.AWS_SECRETKEY;

console.log("SNS INIT");
console.log("Region:", "ap-south-1");
console.log("Access Key Loaded:", accessKeyId ? "YES" : "NO");
console.log("Secret Key Loaded:", secretAccessKey ? "YES" : "NO");

const client = new SNSClient({
    region: "ap-south-1",
    credentials: {
        accessKeyId,
        secretAccessKey,
    },
});

export const publishOtpIN = async (phone, otp) => {

    console.log("----- SNS OTP PROCESS START -----");

    try {

        console.log("Phone received:", phone);
        console.log("OTP generated:", otp);

        if (!phone || phone.trim() === "") {
            console.log("ERROR: Phone number missing");
            throw new Error("No phone number provided");
        }
        const message = `Dear User, OTP to login on Pavithra Jewels is ${otp} - Team Pavithra Jewels`;
        const input = {
            PhoneNumber: phone,
            Message: message
        };

        console.log("SNS Input Payload:", input);

        const command = new PublishCommand(input);
        const data = await client.send(command);

        console.log("SNS SUCCESS RESPONSE:");
        console.log(JSON.stringify(data, null, 2));

        console.log("----- SNS OTP PROCESS END SUCCESS -----");

        return true;

    } catch (err) {
        console.log("----- SNS ERROR -----");
        console.log("Error Name:", err.name);
        console.log("Error Message:", err.message);
        console.log("Full Error Object:", err);
        console.log("Stack:", err.stack);

        console.log("----- SNS OTP PROCESS END FAILED -----");
        return false;
    }
};

