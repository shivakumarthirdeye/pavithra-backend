// controller/userController/userNotificationController.js

import mongoose from "mongoose";
import UserNotification from "../../models/userModels/userNotificationModel.js";
import CustomError from "../../utils/customError.js";
import User from "../../models/userModels/user_model.js";
// GET /notifications
export const getMyNotifications = async (req, res, next) => {
  try {
    const notifications = await UserNotification.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(100);

    res.status(200).json({ notifications });
  } catch (err) {
    next(new CustomError("Could not load notifications", 500));
  }
};

// PATCH /notifications/:id/read
export const markNotificationRead = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return next(new CustomError("Invalid notification id", 400));
    }

    const updated = await UserNotification.findOneAndUpdate(
      { _id: id, userId: req.user._id }, // the user can only touch their own
      { isRead: true },
      { new: true }
    );

    if (!updated) {
      return next(new CustomError("Notification not found", 404));
    }

    res.status(200).json({ notification: updated });
  } catch (err) {
    next(new CustomError("Could not update notification", 500));
  }
};

// PATCH /notifications/read-all
export const markAllNotificationsRead = async (req, res, next) => {
  try {
    const result = await UserNotification.updateMany(
      { userId: req.user._id, isRead: false },
      { isRead: true }
    );

    res.status(200).json({ updated: result.modifiedCount });
  } catch (err) {
    next(new CustomError("Could not update notifications", 500));
  }
};
// POST /register-fcm-token
export const registerFcmToken = async (req, res, next) => {
  try {
    const { token } = req.body;

    if (typeof token !== "string" || !token.trim()) {
      return next(new CustomError("Valid FCM token is required", 400));
    }

    const cleanToken = token.trim();

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $addToSet: { fcmTokens: cleanToken } },
      { new: true, runValidators: true }
    ).select("_id fcmTokens");

    if (!updatedUser) {
      return next(new CustomError("User not found", 404));
    }

    console.log(
      `[FCM REGISTER] userId=${updatedUser._id} tokenCount=${updatedUser.fcmTokens?.length ?? 0}`
    );

    return res.status(200).json({
      success: true,
      message: "FCM token registered successfully",
    });
  } catch (err) {
    console.error(
      "[user-notification] Token registration failed:",
      err.message
    );
    next(new CustomError("Could not register FCM token", 500));
  }
};

// DELETE /register-fcm-token
export const removeFcmToken = async (req, res, next) => {
  try {
    const { token } = req.body;

    if (typeof token !== "string" || !token.trim()) {
      return next(new CustomError("Valid FCM token is required", 400));
    }

    await User.updateOne(
      { _id: req.user._id },
      { $pull: { fcmTokens: token.trim() } }
    );

    return res.status(200).json({
      success: true,
      message: "FCM token removed successfully"
    });
  } catch (err) {
    console.error("[user-notification] Token removal failed:", err.message);
    next(new CustomError("Could not remove FCM token", 500));
  }
};