import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import dotenv from "dotenv";

dotenv.config();

const accessKeyId = process.env.AWS_ACCESSKEY;
const secretAccessKey = process.env.AWS_SECRETKEY;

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
            throw new Error("No phone number provided");
        }

        if (!otp) {
            throw new Error("OTP not provided");
        }

        // Make sure phone is in international format.
        // Example: +919876543210
        let phoneNumber = phone.trim();

        if (/^\d{10}$/.test(phoneNumber)) {
            phoneNumber = `+91${phoneNumber}`;
        }

        /*
         * IMPORTANT:
         * This message MUST match your approved DLT template.
         */
        const message =
            `Dear User, OTP to login on Pavithra Jewels is ${otp} - Team Pavithra Jewels`;

        const input = {
            PhoneNumber: phoneNumber,
            Message: message,

            MessageAttributes: {
                // OTP = Transactional SMS
                "AWS.SNS.SMS.SMSType": {
                    DataType: "String",
                    StringValue: "Transactional",
                },

                // Your approved DLT Sender ID
                "AWS.SNS.SMS.SenderID": {
                    DataType: "String",
                    StringValue: "PHYFAC",
                },

                // India DLT Principal Entity ID
                "AWS.MM.SMS.EntityId": {
                    DataType: "String",
                    StringValue: "1201161771913320995",
                },

                // India DLT Template ID
                "AWS.MM.SMS.TemplateId": {
                    DataType: "String",
                    StringValue: "1207171160066361075",
                },
            },
        };

        console.log("SNS OTP Payload:", {
            ...input,
            MessageAttributes: {
                ...input.MessageAttributes,
            },
        });

        const command = new PublishCommand(input);

        const data = await client.send(command);

        console.log("SNS SUCCESS RESPONSE:");
        console.log(JSON.stringify(data, null, 2));

        console.log("----- SNS OTP PROCESS END SUCCESS -----");

        return true;
    } catch (err) {
        console.log("----- SNS OTP ERROR -----");
        console.log("Error Name:", err.name);
        console.log("Error Message:", err.message);
        console.log("Full Error Object:", err);
        console.log("Stack:", err.stack);
        console.log("----- SNS OTP PROCESS END FAILED -----");

        return false;
    }
};
