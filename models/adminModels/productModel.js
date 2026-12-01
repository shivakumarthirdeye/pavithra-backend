import mongoose, { Schema } from "mongoose";
import getNextSequenceValue from "../../utils/getSequence.js";

const productSchema = new mongoose.Schema({
    _id: {
        type: Number
    },
    productName: {
        type: String,
        required: true
    },
    description: {
        type: String
    },
    tags: {
        type: [String]
    },
    features: {
        itemWeight: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        stoneWeight: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        stoneColor: {
            value: {
                type: String
            },
            status: {
                type: Boolean
            }
        },
        productWidth: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        productHeight: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        feature: {
            value: {
                type: String
            },
            status: {
                type: Boolean
            }
        }
    },
    media: {
        photo: {
            type: [String]
        },
        video: {
            type: [String]
        }
    },
    metalType: {
        type: [String],
        enum: ['GOLD', 'DIAMOND', 'POLKI']
    },
    pricing: {
        totalWeight: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        goldWeight: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        goldRate: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        makingCharges: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        stoneType: {
            value: {
                type: String
            },
            status: {
                type: Boolean
            }
        },
        stoneCharges: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        diamondCarat: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        diamondPerCarat: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        diamondCost: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        polkiCarat: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        polkiPerCarat: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        polkiCost: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        gst: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
        finalSalePrice: {
            value: {
                type: Number
            },
            status: {
                type: Boolean
            }
        },
    },
    discount: {
        discountValue: {
            type: Number
        },
        discountStartdate: {
            type: Date
        },
        discountEnddate: {
            type: Date
        }
    },
    inventory: {
        sku: {
            type: String,
            default: function () {
                return this._id ? `SKU-${this._id}` : null;
            }
        },
        totalstock: {
            type: Number
        }
    },
    shipping: {
        weight: {
            type: Number
        },
        height: {
            type: Number
        },
        length: {
            type: Number
        },
        width: {
            type: Number
        }
    },
    category: {
        productCategory: {
            type: Schema.Types.ObjectId,
            ref: 'Category'
        },
        productSubcategory: {
            type: Schema.Types.ObjectId,
            ref: 'Category'
        }
    },
    gold: {
        type: {
            type: String,
            enum:['k22','k18']
        },
        orderType: {
            type: String,
            enum:['Made to orders','Ready to ship orders']
        }
    },
    featurerdImage: {
        type: String
    },
    status: {
        type: String,
        enum: ['DRAFT', 'OUT OF STOCK', 'PUBLISHED']
    },
    views : {
        type: Number,
        default:0
    },
    isFeaturedOnApp: {
    type: Boolean,
    default: false
},
}, { timestamps: true })

productSchema.pre("save", async function (next) {
    if (this.isNew) {
        this._id = await getNextSequenceValue("PRODUCT")
    }

    next();
})

// Existing text-search index (kept as it was)
productSchema.index({
    productName: "text",
    description: "text",
    tags: "text",
});

/* =====================================================================
   PERFORMANCE INDEXES
   Without these, MongoDB reads EVERY product document for each request
   (COLLSCAN). These match the queries used in controller/userController/products.js
   ===================================================================== */

// getProducts (all products, newest first)
productSchema.index({ createdAt: -1 });

// getProductByCategory + getProducts with categoryId (filter + newest first)
productSchema.index({ "category.productCategory": 1, createdAt: -1 });

// getProducts with subcategory filter + similar products in getProductdetails
productSchema.index({ "category.productSubcategory": 1 });

// similar products in getProductdetails ($or on tags)
productSchema.index({ tags: 1 });

// getPopularProducts (sort by views)
productSchema.index({ views: -1 });

// getMaximumAmountOfProduct + priceRange filter
productSchema.index({ "pricing.finalSalePrice.value": -1 });

const Product = mongoose.model('Product', productSchema)
export default Product