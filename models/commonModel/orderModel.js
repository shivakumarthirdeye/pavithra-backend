import mongoose, { model, Schema } from "mongoose"
import getNextSequenceValue from "../../utils/getSequence.js";

const addressSchema = new mongoose.Schema({

    firstName: { type: String },
    lastName: { type: String },
    country: { type: String },
    companyName: { type: String },
    streetAddress: { type: String },
    landmark: { type: String },
    unit: { type: String },
    city: { type: String },
    state: { type: String },
    pincode: { type: Number },
    phone: { type: String },
    email: { type: String }
});

const orderSchema = new Schema({
    _id: {
        type: Number
    },
    userId: {
        type: Schema.Types.ObjectId,
        ref: "User"
    },
    hdfc_order_id: {
        type: String,
    },
    new_hdfc_order_id: {
        type: String
    },
    status: {
        type: String,
        enum: ['PENDING', 'CHARGED'],
        default: 'PENDING',
        required: true,
    },
    panImage: { type: String },
    panNumber: { type: String },
    gstIN: { type: String },
    companyName: { type: String },
    products: [
        {
            productId: {
                type: Number,
                ref: "Product"
            },
            productName: {
                type: String,
            },
            quantity: {
                type: Number
            },
            totalPrice: {
                type: Number
            },
            sellingPrice: {
                type: Number
            },
            discount: {
                type: Number
            },
            orderType: {
                type: String,
                enum: ['Made to orders', 'Ready to ship orders']
            },
            totalWeight: {
                type: Number
            },
            stoneCharges: {
                type: Number
            },
            makingCharges: {
                type: Number
            },
            gst: {
                type: Number
            },
            status: {
                type: [
                    {
                        name: {
                            type: String,
                            enum: ["NEW", "PROCESSING", "SHIPPED", "DELIVERED", "CONFIRMED", "READY TO SHIP"],
                            default: "NEW"
                        },
                        date: {
                            type: Date,
                            default: Date.now()
                        }
                    }
                ],
                default: [{ name: "NEW", date: Date.now() }]
            },
            adPaymentAmount: {
                type: Number
            },
            selectedPaymentType: {
                type: String
            },
            extraWeight: {
                type: String
            },
            pendingAmount: {
                type: Number
            },
            weigthStatus: {
                type: String,
                enum: ['INCREASED', 'DECREASED']
            },
            customerNote: {
                type: String
            },
        }
    ],

    orderType: {
        type: String,
        enum: ['Made to orders', 'Ready to ship orders']
    },

    billingAddress: addressSchema,
    shippingAddress: addressSchema,
    payment: {
        id: {
            type: String
        },
        type: {
            type: String
        },
        status: {
            type: String,
            enum: ['Ad Paid', 'Fully Paid']
        },
        method: {
            type: String,
            enum: ['RAZORPAY', 'HDFC']
        }

    },
    goldRate18k: {
        type: Number,
    },
    goldRate22k: {
        type: Number,
    },
    total: {
        type: Number
    },
    couponCode: {
        type: String
    },
    discount: {
        type: Number
    },
    subTotal: {
        type: Number
    },
    shippingRate: {
        type: Number
    },
    gst: {
        type: Number
    },
    grandTotal: {
        type: Number
    },
    advancePaid: {
        type: Number
    },
    weigthStatus: {
        type: String,
        enum: ['INCREASED', 'DECREASED']
    },
    extraWeight: {
        type: String
    },
    pendingAmount: {
        type: Number
    },
    customerNote: {
        type: String
    },

    isMutlipleOrder: {
        type: Boolean,
        default: false
    },

    isTrashed: {
        type: Boolean,
        default: false
    },
    paidAmount: {
        type: Number,
    }

}, { timestamps: true })


orderSchema.pre("save", async function (next) {
    if (this.isNew) {
        this._id = await getNextSequenceValue("ORDER")
    }

    next();
})

const Order = mongoose.model('Order', orderSchema)
export default Order
