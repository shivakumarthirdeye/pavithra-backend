import Coupon from "../../models/adminModels/couponsModule.js";
import User from "../../models/userModels/user_model.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";

export const getValidCoupons = async (req, res, next) => {
  try {
    const now = new Date();
    const { code } = req.query;

    // Build query object
    const query = {};
    if (code) {
      query.code = { $regex: new RegExp(code, "i") };
    }

    const coupons = await Coupon.find(query);

    const data = coupons.map(coupon => ({
      ...coupon._doc,
      valid: coupon.noDurationLimit || (coupon.endDate && coupon.endDate >= now),
    }));

    return sendResponse(res, 200, data);
  } catch (error) {
    return next(new CustomError(error.message || "Failed to fetch coupons", 500));
  }
};





export const applyCoupon = async (req, res, next) => {
  const userId = req.user._id
  const { couponCode, checkoutPrice, bankName } = req.body;
  try {

    // Validate inputs
    if (!userId || !couponCode || !checkoutPrice) {
      return next(new CustomError("User ID, coupon code, and checkout price are required", 400));
    }

    const now = new Date();

    // Find the coupon by code
    const coupon = await Coupon.findOne({ code: couponCode });
    if (!coupon) {
      return next(new CustomError("Invalid coupon code", 404));
    }

    // Check if the coupon is expired
    if (!coupon.noDurationLimit && coupon.endDate < now) {
      return next(new CustomError("Coupon has expired", 400));
    }

    // Check if the checkout price meets the minimum requirement
    if (checkoutPrice < coupon.minimumCheckoutValue) {
      return next(
        new CustomError(`Minimum checkout value for this coupon is ${coupon.minimumCheckoutValue}`, 400)
      );
    }

    // Check if the coupon usage limit is exceeded
    if (!coupon.noUsageLimit && coupon.usageLimit <= 0) {
      return next(new CustomError("Coupon usage limit has been reached", 400));
    }

    // Check if the user has already claimed the coupon
    const user = await User.findById(userId);
    if (!user) {
      return next(new CustomError("User not found", 404));
    }

    if (user.claimedCoupons?.includes(couponCode)) {
      return next(new CustomError("You have already claimed this coupon", 400));
    }

    // Handle discount calculation
    let discount = 0;
    switch (coupon.type) {
      case "Percentage Discount":
        discount = (checkoutPrice * coupon.discountValue) / 100;
        break;

      case "Fixed Discount":
        discount = coupon.discountValue;
        break;

      case "Bank Discount":
        if (!bankName) {
          return next(new CustomError("Bank name is required for this coupon", 400));
        }

        // Assuming `appliesTo` in coupon contains the allowed bank names
        if (!coupon.appliesTo?.includes(bankName)) {
          return next(new CustomError(`This coupon is not valid for ${bankName}`, 400));
        }

        discount = coupon.discountValue;
        break;

      default:
        return next(new CustomError("Invalid coupon type", 400));
    }

    // Ensure the discounted price is not less than 0
    const discountedPrice = Math.max(0, checkoutPrice - discount);
     

    return sendResponse(res, 200, {
      message: "Coupon applied successfully",
      couponCode,
      discount,
      total:discountedPrice,
    });
  } catch (error) {
    return next(new CustomError(error.message || "Failed to apply coupon", 500));
  }
};
