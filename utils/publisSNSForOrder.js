import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import dotenv from "dotenv"
dotenv.config();

// TODO change the key for production
const accessKeyId = process.env.AWS_ACCESSKEY;
const secretAccessKey = process.env.AWS_SECRETKEY;

const client = new SNSClient({
    region: "ap-south-1",
    credentials: {
        accessKeyId,
        secretAccessKey,
    },
});

export const publisSNSForOrder = async (phone,customerName) => {
    try {
        // console.log("phone,customerName", phone,customerName)

        if (!phone || phone.trim() === "") {
            throw new Error("No phone number provided");
        }

        const message = `Dear ${[customerName]},
Thank you for shopping with Pavithra Jewels! ✨

We're pleased to confirm that your order has been successfully placed. You will receive an update once your product has been shipped.

Team Pavithra Jewels`

        const input = {
            PhoneNumber: phone,
            Message: message,
            // MessageAttributes: {
            //     'AWS.SNS.SMS.SenderID': {
            //         'DataType': 'String',
            //         'StringValue': 'PHYFAC' // Replace with your approved sender ID
            //     },
            //     'AWS.SNS.SMS.SMSType': {
            //         'DataType': 'String',
            //         'StringValue': 'Transactional' // or 'Promotional', depending on your message type
            //     },
            //     'AWS.MM.SMS.EntityId': {
            //         'DataType': 'String',
            //         'StringValue': '1201161771913320995'
            //     },
            //     'AWS.MM.SMS.TemplateId': {
            //         'DataType': 'String',
            //         'StringValue': "1207171160066361075"
            //     }
            // },
        };

        const command = new PublishCommand(input);
        const data = await client.send(command);
        console.log(data)
        return true
    } catch (err) {
        console.log("error", err)
        return false
    }
}

