import { transport } from "../../config/nodemailer.js";
import Otp from "../../models/commonModel/otpModel.js";
import User from "../../models/userModels/user_model.js";
import { sendOtpEmail, storeOtp } from "../../services/otpService.js";
import { sendEmail } from "../../services/sendMail.js";
import CustomError from "../../utils/customError.js";
import { publishOtpIN } from "../../utils/publiseSNS.js";
import sendResponse from "../../utils/sendResponse.js";
import otpGenerator from "otp-generator";


export const getUserProfile = async (req, res, next) => {
    const { _id } = req.user
    try {

        console.log(_id);

        const data = await User.findById({ _id: _id })
        if (!data) {
            return next(new CustomError('user not found', data))
        }
        return sendResponse(res, 200, data)

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}


export const updateUserProfile = async (req, res, next) => {

    const { _id } = req.user
    const { email, phone } = req.body
    try {

        if (!_id) {
            return next(new CustomError('user not exist', 404))
        }
        const isEmailExist = await User.findOne({
            email,
            $nor: [
                {
                    _id: _id,
                },
            ],
        });

        if (isEmailExist) {
            return next(new CustomError("user already exist", 400));
        }

        const isPhoneExist = await User.findOne({
            phone,
            $nor: [
                {
                    _id: _id,
                },
            ],
        });

        if (isPhoneExist) {
            return next(new CustomError("Phone Number already Registered"));
        }

        // const countryCode = "+91";
        const user = await User.findById(_id);

        const OTP = otpGenerator.generate(6, {
            digits: true,
            lowerCaseAlphabets: false,
            upperCaseAlphabets: false,
            specialChars: false,
        });
        // const OTP = '000000'

        await Otp.create({
            phone,
            email,
            // countryCode,
            type: "USER",
            purpose: "PROFILE_UPDATE",
            otp: OTP,
        });

        //   await publishOtpIN(`${phone}`, otpPhone);

        if (email && email !== user.email) {
            await storeOtp(email, OTP);
            await sendOtpEmail(email, OTP);

            return sendResponse(res, 200, { message: "Otp sent successfully" });

        } else if (phone && phone !== user.phone) {

            await publishOtpIN(`${phone}`, OTP);

            return sendResponse(res, 200, { message: "Otp sent successfully" });
        }
        const data = await User.findByIdAndUpdate(
            _id,
            {
                $set: {
                    ...req.body,
                },
            },
            { new: true, returnDocument: true }
        );

        return sendResponse(res, 200, { data, message: "profile updated succesfully" })

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}

export const verifyEditProfileOtp = async (req, res, next) => {
    try {

        const { _id } = req.user;

        const { otp, email } = req.body;

        console.log("req.body", req.body)

        const user = await User.findById(_id)

        if (!user) {
            return next(new CustomError("No user found"));
        }

        const otpHolder = await Otp.find({
            otp: otp,
            // type: "USER",
            // purpose: "PROFILE_UPDATE",
        });

        console.log("otp holder", otpHolder)

        if (otpHolder.length === 0) {
            return next(new CustomError("Invalid OTP", 400));
        }

        const rightOtpFind = otpHolder[otpHolder.length - 1];

        // Compare otp with hashed otp
        const validUser = otp === rightOtpFind.otp;

        if (!validUser) {
            return next(new CustomError("Invalid otp entered", 400));
        }
        await Otp.deleteMany({ otp: otp });

        // const rightOtpFind = otpHolder[otpHolder.length - 1];

        const updateData = {};
        if (rightOtpFind.email) {
            updateData.email = rightOtpFind.email;
        }
        if (rightOtpFind.phone) {
            updateData.phone = rightOtpFind.phone;
        }



        await User.findByIdAndUpdate(
            _id,
            {
                $set:
                    updateData

            },
            { new: true, returnDocument: true }
        )

        return sendResponse(res, 200, { message: "Updated successfully" });
    } catch (error) {
        return next(new CustomError(error.message, 500));
    }
}

export const addShippingAddress = async (req, res, next) => {
    const { _id } = req.user



    try {
        const user = await User.findById({ _id });

        if (!user) {
            return next(new CustomError('User not found.', 404));
        }

        user.shippingAddress.push(req.body);
        await user.save();
        return sendResponse(res, 200, { message: 'Shipping address added successfully.', user })
    } catch (err) {
        console.error(err);
        next(new CustomError('Failed to add shipping address.', 500));
    }
};



export const editShippingAddress = async (req, res, next) => {

    const { _id } = req.user
    const { addressId } = req.body;
    const updatedAddress = req.body

    try {
        const user = await User.findById({ _id });

        if (!user) {
            return next(new CustomError('User not found.', 404));
        }

        const addressIndex = user.shippingAddress.findIndex(addr => addr._id.toString() === addressId);

        if (addressIndex === -1) {
            return next(new CustomError('Shipping address not found.', 404));
        }

        user.shippingAddress[addressIndex] = {
            ...user.shippingAddress[addressIndex]._doc,
            ...updatedAddress,
        };

        await user.save();
        return sendResponse(res, 200, { message: 'Shipping address updated successfully.', user })

    } catch (err) {
        console.error(err);
        next(new CustomError('Failed to update shipping address.', 500));
    }
};

export const deleteShippingAddress = async (req, res, next) => {
    try {
        const userId = req.user._id; // Get current user's ID from auth middleware
        const addressId = req.params.id; // Get shipping address ID from route params

        const user = await User.findById(userId);

        if (!user) {
            return next(new CustomError("User not found", 404));
        }

        // Check if the address exists
        const addressExists = user.shippingAddress.some(
            addr => addr._id.toString() === addressId
        );

        if (!addressExists) {
            return next(new CustomError("Shipping address not found", 404));
        }

        // Remove only that address
        user.shippingAddress = user.shippingAddress.filter(
            addr => addr._id.toString() !== addressId
        );

        await user.save();

        return sendResponse(res, 200, {
            message: "Shipping address deleted successfully",
            user,
        });
    } catch (err) {
        console.error(err);
        return next(new CustomError("Failed to delete shipping address", 500));
    }
};
export const deleteBillingAddress = async (req, res, next) => {
    try {
        const userId = req.user._id; // Get current user's ID from auth middleware
        const addressId = req.params.id; // Get shipping address ID from route params

        const user = await User.findById(userId);

        if (!user) {
            return next(new CustomError("User not found", 404));
        }

        // Check if the address exists
        const addressExists = user.billingAddress.some(
            addr => addr._id.toString() === addressId
        );

        if (!addressExists) {
            return next(new CustomError("Billing address not found", 404));
        }

        // Remove only that address
        user.billingAddress = user.billingAddress.filter(
            addr => addr._id.toString() !== addressId
        );

        await user.save();

        return sendResponse(res, 200, {
            message: "Billing address deleted successfully",
            user,
        });
    } catch (err) {
        console.error(err);
        return next(new CustomError("Failed to delete Billing address", 500));
    }
};



export const getShippingAddresses = async (req, res, next) => {
    const { _id } = req.user

    try {
        const user = await User.findById({ _id }, 'shippingAddress'); // Only fetch the shippingAddress field.

        if (!user) {
            return next(new CustomError('User not found.', 404));
        }

        res.status(200).json({ message: 'Shipping addresses retrieved successfully.', shippingAddress: user.shippingAddress });
    } catch (err) {
        console.error(err);
        next(new CustomError('Failed to retrieve shipping addresses.', 500));
    }
};

export const contactUs = async (req, res, next) => {

    try {
        const { name, phone, email, message } = req.body;

        const html = `
                <html>
            <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
              <table style="width: 100%; max-width: 600px; margin: 20px 0; border-collapse: collapse;">
                <tr style="background-color: #f9f9f9;">
                  <td style="padding: 10px; border: 1px solid #ddd;"><strong>Name</strong></td>
                  <td style="padding: 10px; border: 1px solid #ddd;">${name}</td>
                </tr>
                <tr>
                  <td style="padding: 10px; border: 1px solid #ddd;"><strong>Phone</strong></td>
                  <td style="padding: 10px; border: 1px solid #ddd;">${phone}</td>
                </tr>
                <tr style="background-color: #f9f9f9;">
                  <td style="padding: 10px; border: 1px solid #ddd;"><strong>Email</strong></td>
                  <td style="padding: 10px; border: 1px solid #ddd;">${email}</td>
                </tr>
                <tr>
                  <td style="padding: 10px; border: 1px solid #ddd;"><strong>Message</strong></td>
                  <td style="padding: 10px; border: 1px solid #ddd;">${message}</td>
                </tr>
              </table>
            </body>
          </html>
          `;
        const subject = "Contact Us";

        await sendEmail({
            to: "pavithrajewels916@gmail.com",
            subject,
            html,
        });

        return sendResponse(res, 200, { message: "Thank you for contacting us" });
    } catch (error) {
        return next(new CustomError(error.message, 500));
    }
};
