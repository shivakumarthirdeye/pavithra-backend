// controller/userController/userNotificationController.js

import mongoose from "mongoose";
import UserNotification from "../../models/userModels/userNotificationModel.js";
import CustomError from "../../utils/customError.js";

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