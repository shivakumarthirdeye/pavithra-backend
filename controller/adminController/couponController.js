import Coupon from "../../models/adminModels/couponsModule.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";

export const addCoupon = async (req, res, next) => {
    try {
      const { name, code } = req.body;
  
      const existingCoupon = await Coupon.findOne({
        $or: [{ name }, { code }],
      });
  
      if (existingCoupon) {
        return next(new CustomError(`A coupon with the same ${existingCoupon.name === name ? 'name' : 'code'} already exists`, 400));
      }
  
      const coupon = await Coupon.create(req.body);
  
      return sendResponse(res, 201, {
        message: 'Coupon created successfully',
        data: coupon,
      });
    } catch (error) {
      return next(new CustomError(error.message || 'Failed to create coupon', 500));
    }
  };
  


  export const getCoupons = async (req, res, next) => {
    try {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 10;
      const search = req.query.search || "";
      const status = req.query.status || "";
      const sortBy = req.query.sortBy || "createdAt";
      const order = req.query.order === "asc" ? 1 : -1;
  
      const now = new Date();
  
      // Define base match conditions
      const matchConditions = {};
  
      if (search) {
        matchConditions.name = { $regex: new RegExp(`^${search}`, "i") };
      }
  
      if (status) {
        matchConditions.status = status;
      }
  
      // Add dynamic `status` field to the aggregation pipeline
      const pipeline = [
        {
          $addFields: {
            status: {
              $cond: [
                { $and: [{ $lt: ["$endDate", now] }, { $ne: ["$noDurationLimit", true] }] },
                "expired",
                "active",
              ],
            },
          },
        },
        {
          $match: matchConditions,
        },
      ];
  
      // Count the total items
      const totalItems = await Coupon.aggregate([...pipeline, { $count: "count" }]);
      const totalCount = totalItems.length ? totalItems[0].count : 0;
  
      // Add sorting, pagination, and data retrieval to the pipeline
      pipeline.push(
        { $sort: { [sortBy]: order } },
        { $skip: (page - 1) * limit },
        { $limit: limit }
      );
  
      const data = await Coupon.aggregate(pipeline);
  
      // Calculate total pages
      const totalPages = Math.ceil(totalCount / limit);
  
      // Send the response with metadata
      return sendResponse(res, 200, data, {
        totalPages,
        currentPage: page,
        limit,
        totalItems: totalCount,
      });
    } catch (error) {
      return next(new CustomError(error.message || "Failed to fetch coupons", 500));
    }
  };
  
  export const exportCoupons = async (req, res, next) => {
    try {
    
  
     
      // Add dynamic `status` field to the aggregation pipeline
      const pipeline = [
        {
          $addFields: {
            status: {
              $cond: [
                { $and: [{ $lt: ["$endDate", now] }, { $ne: ["$noDurationLimit", true] }] },
                "expired",
                "active",
              ],
            },
          },
        },
        {
          $match: matchConditions,
        },
      ];
  
    
  
      const data = await Coupon.aggregate(pipeline);
  
     
      return sendResponse(res, 200, data);
    } catch (error) {
      return next(new CustomError(error.message || "Failed to fetch coupons", 500));
    }
  };
  
  

  export const getCouponById = async (req, res, next) => {
    try {
      const { id } = req.params;
      const data = await Coupon.findById(id);
      if (!data) {
        return next(new CustomError('Coupon not found', 404));
      }
      return sendResponse(res, 200,  data);
    } catch (error) {
      return next(new CustomError(error.message || 'Failed to fetch coupon', 500));
    }
  };

  export const updateCoupon = async (req, res, next) => {
    try {
      const { id } = req.params;
      const { name, code } = req.body;
  
      const existingCoupon = await Coupon.findOne({
        $or: [{ name }, { code }],
        _id: { $ne: id }, 
      });
  
      if (existingCoupon) {
        return next(new CustomError(`A coupon with the same ${existingCoupon.name === name ? 'name' : 'code'} already exists`, 400));
      }
  
      // Proceed with the update
      const coupon = await Coupon.findByIdAndUpdate(id, req.body, { new: true, runValidators: true });
      if (!coupon) {
        return next(new CustomError('Coupon not found', 404));
      }
  
      return sendResponse(res, 200, { message: 'Coupon updated successfully', data: coupon });
    } catch (error) {
      return next(new CustomError(error.message || 'Failed to update coupon', 500));
    }
  };
  
  
  
  export const deleteCoupon = async (req, res, next) => {
    try {
      const { id } = req.params;
      const coupon = await Coupon.findByIdAndDelete(id);
      if (!coupon) {
        return next(new CustomError('Coupon not found', 404));
      }
      return sendResponse(res, 200, { message: 'Coupon deleted successfully', data: coupon });
    } catch (error) {
      return next(new CustomError(error.message || 'Failed to delete coupon', 500));
    }
  };
  