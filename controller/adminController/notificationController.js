import notificationModel from "../../models/adminModels/notificationModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";


export const getAllNotifications = async (req, res, next) => {
    try {
        let {
            page = 1,
            limit = 10,
            sortBy = "createdAt",
            order = "desc",
        } = req.query;

        page = Math.max(1, parseInt(page));
        limit = Math.max(1, Math.min(parseInt(limit), 100));
        const skip = (page - 1) * limit;
        const query = { receiver: "admin" };

        // Sort options
        const sortOptions = {
            isRead: { isRead: order === "asc" ? 1 : -1 },
            createdAt: { createdAt: order === "asc" ? 1 : -1 },
            title: { title: order === "asc" ? 1 : -1 },
        };

        const sortCriteria = sortOptions[sortBy] || { createdAt: -1 };

        const notifications = await notificationModel
            .find(query)
            .sort(sortCriteria)
            .skip(skip)
            .limit(limit)
            .lean()
            .exec();

        const totalNotifications = await notificationModel.countDocuments(query);
        const unReadedNotifications = await notificationModel.countDocuments({
            receiver: "admin",
            isRead: false,
        });

        const totalPages = Math.ceil(totalNotifications / limit);
        const pageNotifications = notifications.length;
        const isFirst = page === 1;
        const isLast = page === totalPages || totalPages === 0;
        const hasNext = page < totalPages;
        const hasPrevious = page > 1;

        return sendResponse(res, 200, {
            notifications,
            unReadedNotifications,
            totalNotifications,
            totalPages,
            pageNotifications,
            isFirst,
            isLast,
            hasNext,
            hasPrevious,
        });

    } catch (error) {
        return next(new CustomError(error.message || "Failed to fetch notifications", 400));
    }
};

export const ReadedNotifications = async (req, res, next) => {
    try {

        const { id } = req.params;



        const notification = await notificationModel.findByIdAndUpdate(
            id,
            { isRead: true },
            { new: true }
        );

        return res.status(200).json({ message: 'Notification marked as read', notification });

    } catch (error) {
        return next(new CustomError(error.message, 400));
    }
};

export const markAllNotificationsAsRead = async (req, res, next) => {
    try {
        await notificationModel.updateMany({ receiver: "admin", isRead: false }, { $set: { isRead: true }});

        return res.status(200).json({ message: 'All notifications marked as read.' });
    } catch (error) {
        return next(new CustomError(error.message, 400));
    }
};

export const deleteAllReadNotifications = async (req, res, next) => {
    try {
        await notificationModel.deleteMany({ receiver: "admin", isRead: true });

        return res.status(200).json({ message: 'All read notifications deleted successfully.' });
    } catch (error) {
        return next(new CustomError(error.message, 400));
    }
};
