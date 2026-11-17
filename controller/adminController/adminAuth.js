import Admin from "../../models/adminModels/admin_model.js";
import { sendOtpEmail } from "../../services/otpService.js";
import { sendEmail } from "../../services/sendMail.js";
import { EMAIL_ACCENT_STYLE, renderBrandedEmail } from "../../services/emailBranding.js";
import { comparePassword, encryptPassword } from "../../utils/crypto.js";
import CustomError from "../../utils/customError.js";
import JwtService from "../../utils/jwtService.js";
import sendResponse from "../../utils/sendResponse.js";
import crypto from "crypto";
import dotenv from "dotenv";
dotenv.config();


export const adminLogin = async (req, res, next) => {
    const { email, password } = req.body;

    try {
        // Find admin by email
        const admin = await Admin.findOne({ email });

        if (!admin) {
            return next(new CustomError('Invalid email or password', 401))
        }

        // Check if password matches
        const isMatch = comparePassword(password, admin.password);

        if (!isMatch) {
            return next(new CustomError('Invalid email or password', 401))
        }

        const token = await JwtService.sign({ _id: admin._id, email: admin.email, isAdmin: true })

        return sendResponse(res, 200, { message: 'Login successful', token })


    } catch (error) {
        console.error('Error during admin login:', error);
        return next(new CustomError('Server error', 500))
    }
};

export const createAdmin = async (req, res, next) => {

    const { email, password, recoveryEmail } = req.body

    if (email === recoveryEmail) {
        return next(new CustomError('Email and recoveryEmail should not be the same', 400))
    }
    try {
        const adminExists = await Admin.findOne({ email });

        //checking admin existance
        if (adminExists) {
            return next(new CustomError('Admin Already exist', 400))
        }


        //encrypting the pass
        const encryptedPass = encryptPassword(password)

        //storing password
        const data = await Admin.create({
            ...req.body,
            password: encryptedPass,
        })

        return sendResponse(res, 200, { message: 'admin created successfully!', data })

    } catch (error) {
        console.error('Error creating admin:', error);
        return next(new CustomError())
    }
};

// Forgot Password - Send OTP
export const adminForgotPass = async (req, res, next) => {
    const { email } = req.body;

    const token = crypto.randomBytes(20).toString('hex');

    const html = renderBrandedEmail({
        content: `
            <p>Please click on the link below to reset your password:</p>
            <p>
                <a href="${process.env.WEBSITE_BASE_URL}/login/resetPassword/${token}" style="${EMAIL_ACCENT_STYLE} display: inline-block; padding: 10px 20px; border-radius: 3px; color: #222222; font-weight: 600; text-decoration: underline;">
                    Reset Password
                </a>
            </p>
            <p>This link will expire in 1 hour.</p>
        `,
    });
    const subject = 'Your Reset Password Link';

    try {
        const admin = await Admin.findOne({ email })
        if (!admin) {
            return next(new CustomError('Admin not found', 404))
        }

        await Admin.findOneAndUpdate({ email },
            {
                $set: {
                    resetPasswordToken: token,
                    resetPasswordExpires: Date.now() + 3600000
                }
            }
        );

        await sendEmail({
            to: email,
            subject,
            html,
        });

        return sendResponse(res, 200, { message: 'Reset link has been sent to your email,please check and reset the password' })

    } catch (err) {
        console.log(err);
        return next(new CustomError('server error', 500))
    }
};

export const resetAdminPassword = async (req, res, next) => {
    const { password, confirmPassword, token } = req.body;
    try {

        let admin = await Admin.findOne({
            resetPasswordToken: token,
            resetPasswordExpires: {
                $gt: Date.now()
            }
        })

        //check token expiry and user existance
        if (!admin) {
            return next(new CustomError("Invalid or expired token", 400))
        }

        //encrypting the password
        const encryptedPass = encryptPassword(password)
        const encryptedConfirmPass = encryptPassword(confirmPassword)

        //updating password
        admin.password = encryptedPass;
        admin.confirmPassword = encryptedConfirmPass;
        admin.resetPasswordToken = "";
        admin.save();

        return sendResponse(res, 200, { message: "Password updated successfully" })

    } catch (error) {
        console.error('Error resetting password:', error);
        return res.status(500).json({ message: 'Server error' });
    }
};

export const getAdminprofile = async (req, res, next) => {
    try {

        const data = await Admin.findOne({ _id: req.userId }).select('-password')
        if (!data) {
            return next(new CustomError('admin not found', 404))
        }
        return sendResponse(res, 200, data)

    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}


export const editAccount = async (req, res, next) => {
    try {
        const { email, recoveryEmail } = req.body;

        const admin = await Admin.findOne({ _id: req.userId })
        if (!admin) {
            return next(new CustomError('admin not found', 404))
        }

        const isExist = await Admin.findOne({
            email,
            recoveryEmail,
            $nor: [
                {
                    _id: req.userId,
                },
            ],
        });

        if (isExist) {
            return next(new CustomError("Admin already exist", 400));
        }

        const data = await Admin.findByIdAndUpdate(
            req.userId,
            {
                $set: {
                    ...req.body,
                },
            },
            { new: true, returnDocument: true }
        );


        return sendResponse(res, 200, { message: 'Admin edited successfully', data });

    } catch (err) {
        console.log(err);
        return next(new CustomError());
    }
};

export const changeAdminPassword = async (req, res, next) => {
    const { currentPassword, password } = req.body;
    try {
        const admin = await Admin.findOne({ _id: req.userId })
        if (!admin) {
            return next(new CustomError('admin not found'))
        }

        const isMatch = comparePassword(currentPassword, admin.password);

        if (!isMatch) {
            return next(new CustomError('current password is incorrect', 400))
        }
        const encryptedPass = encryptPassword(password)

        admin.password = encryptedPass;
        admin.save();

        return sendResponse(res, 200, { message: 'password resets successfully', admin })
    } catch (err) {
        console.log(err);
        return next(new CustomError())
    }
}
