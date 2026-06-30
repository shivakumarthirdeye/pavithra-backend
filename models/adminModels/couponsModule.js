  import mongoose from 'mongoose';

  const couponSchema = new mongoose.Schema(
    {
      name: {
        type: String,
      },
      code: {
        type: String,
        unique: true,
      },
      description: {
        type: String,
      },
      type: {
        type: String,
        enum: ['Fixed Discount', 'Percentage Discount', 'Bank Discount'],
      },
      discountValue: {
        type: Number,
      },
      currency: {
        type: String,
        default: 'INR',
      },
      appliesTo: {
        type: String, 
      },
      startDate: {
        type: Date,
      },
      endDate: {
        type: Date,
      },
      minimumCheckoutValue:{
          type:Number,
      },
      noDurationLimit: {
        type: Boolean,
        default: false,
      },
      usageLimit: {
        type: Number,
      },
      noUsageLimit: {
        type: Boolean,
        default: false,
      },
    },
    {
      timestamps: true,
    }
  );


  const Coupon = mongoose.model('Coupon', couponSchema);
  export default Coupon
