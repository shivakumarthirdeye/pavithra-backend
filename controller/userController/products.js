import Category from "../../models/adminModels/categoryModel.js";
import GoldRate from "../../models/adminModels/goldRateModel.js";
import Product from "../../models/adminModels/productModel.js";


import Order from "../../models/commonModel/orderModel.js";
import Review from "../../models/commonModel/reviewsModel.js";
import CustomError from "../../utils/customError.js";
import sendResponse from "../../utils/sendResponse.js";



// export const migrateS3Urls = async (req, res, next) => {
//   try {
//     const OLD = "pavitra-jewellery";
//     const NEW = "pavithra-jewels";

//     // write here


//     res.json({ message: "test migrated successfully" });

//   } catch (err) {
//     next(err);
//   }
// };



/* =====================================================================
   PERFORMANCE HELPERS
   ===================================================================== */

// Small in-memory cache (per server process). Stores promises so that
// many users hitting the same URL at the same moment share ONE db query.
const CACHE_TTL_MS = 60 * 1000;        // product lists: 60 seconds
const GOLD_RATE_TTL_MS = 60 * 1000;    // gold rate: 60 seconds
const CACHE_MAX_ENTRIES = 200;

// Category fields sent inside each product in getProductByCategory.
// The full category document was being copied into EVERY product in the
// response; if a category holds big data (image, long text, sub-lists) the
// payload explodes. Add other field names here ONLY if the app needs them,
// e.g. 'name image'.
const CATEGORY_FIELDS = 'name';
const cache = new Map();

const getCached = (key, ttl, loader) => {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;

  const value = loader();
  cache.set(key, { value, expires: Date.now() + ttl });

  // Do not keep failed results in the cache
  value.catch(() => cache.delete(key));

  // Keep memory bounded
  if (cache.size > CACHE_MAX_ENTRIES) {
    cache.delete(cache.keys().next().value);
  }

  return value;
};

// Call this from your admin controllers after a product / gold rate / offer
// is created, updated or deleted so customers see changes immediately.
export const clearProductCache = () => cache.clear();

// Gold rate changes rarely, so there is no need to hit the DB on every request
const getGoldRate = () =>
  getCached("goldRate", GOLD_RATE_TTL_MS, () =>
    GoldRate.find().select("k22 k18").lean()
  );

// Prints how long a step took in the backend terminal
const startTimer = (label) => {
  const start = Date.now();
  return () => console.log(`[PERF] ${label}: ${Date.now() - start}ms`);
};

// Escape user text before turning it into a RegExp
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Optional pagination: ?page=1&limit=20. If "limit" is not sent, everything
// is returned (same behaviour as before).
const paginate = (req, res, data) => {
  const limit = parseInt(req.query.limit, 10);
  if (!limit || limit < 1) return data;

  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const total = data.length;

  res.set({
    "X-Total-Count": String(total),
    "X-Total-Pages": String(Math.ceil(total / limit)),
    "Access-Control-Expose-Headers": "X-Total-Count, X-Total-Pages",
  });

  return data.slice((page - 1) * limit, page * limit);
};






export const validateDiscount = (discount) => {

  const currentDate = new Date();
  const validDiscount =
    discount &&
    discount.discountValue &&
    discount.discountStartdate &&
    discount.discountEnddate &&
    new Date(discount.discountStartdate) <= currentDate &&
    new Date(discount.discountEnddate) >= currentDate;

  return validDiscount
}

export function calculatePrice(pricing, discount, goldrate) {
  const validate = validateDiscount(discount);

  const goldPrice = pricing?.goldWeight?.value * goldrate || 0;
  const makingChargesPercentage = pricing?.makingCharges?.value || 0;
  const stoneCharges = pricing?.stoneCharges?.value || 0;
  const diamondCost = pricing?.diamondCost?.value || 0;
  const polkiCost = pricing?.polkiCost?.value || 0;
  const gstPercentage = pricing?.gst?.value || 0;

  // Apply percentage-based making charges
  const makingCharges = (goldPrice * makingChargesPercentage) / 100;

  // Calculate subtotal before GST
  const subtotal = goldPrice + makingCharges + stoneCharges + diamondCost + polkiCost;

  // Apply percentage-based GST
  const gst = (gstPercentage / 100) * subtotal;

  // Total price including GST
  const total = subtotal + gst;

  // Apply discount if valid
  const discountPercentage = validate ? discount?.discountValue : 0;
  const sellingPrice = total - (total * discountPercentage) / 100;

  // Keep calculation precision and truncate only the final INR prices.
  return {
    totalPrice: Math.trunc(total),
    sellingPrice: Math.trunc(sellingPrice),
    discountPercentage,
    makingCharges,
    gst
  };
}




export const getProductByCategory = async (req, res, next) => {
  const { id } = req.params;

  // Optional paging: ?page=1&limit=20  (limit missing = everything, as before)
  const limit = parseInt(req.query.limit, 10);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const paged = limit > 0;

  try {
    const done = startTimer(`getProductByCategory ${id}${paged ? ` page ${page}` : ""}`);

    const { data, total } = await getCached(
      `byCategory:${id}:${paged ? `${page}:${limit}` : "all"}`,
      CACHE_TTL_MS,
      async () => {
        const filter = { 'category.productCategory': id };

        let productQuery = Product.find(filter)
          .select(
            '_id productName pricing discount status featurerdImage category gold createdAt'
          )
          .populate({ path: 'category.productCategory', select: CATEGORY_FIELDS })
          .sort({ createdAt: -1 });

        // Paging happens IN THE DATABASE, so only one page of products is
        // ever read from MongoDB and sent to the server.
        if (paged) {
          productQuery = productQuery.skip((page - 1) * limit).limit(limit);
        }

        const dbDone = startTimer("getProductByCategory db");
        const [products, goldRate, count] = await Promise.all([
          productQuery.lean(),
          getGoldRate(),
          paged ? Product.countDocuments(filter) : Promise.resolve(null)
        ]);
        dbDone();

        const items = products.map((product) => {
          const goldrate =
            String(product?.gold?.type).toLowerCase() === 'k22'
              ? goldRate[0]?.k22
              : goldRate[0]?.k18;

          const { totalPrice, sellingPrice } = calculatePrice(
            product.pricing,
            product.discount,
            goldrate
          );

          const validate = validateDiscount(product?.discount);

          return {
            _id: product._id,
            productName: product.productName,
            discount: validate ? product?.discount?.discountValue : 0,
            totalPrice,
            sellingPrice,
            status: product.status,
            featurerdImage: product?.featurerdImage,
            category: product?.category,
            gold: product?.gold
          };
        });

        return { data: items, total: count };
      }
    );

    done();
    console.log(`[PERF] byCategory ${id}: returned ${data.length} products${total != null ? ` of ${total}` : ""}`);

    if (paged) {
      res.set({
        "X-Total-Count": String(total),
        "X-Total-Pages": String(Math.ceil(total / limit)),
        "Access-Control-Expose-Headers": "X-Total-Count, X-Total-Pages",
      });
    }

    return sendResponse(res, 200, data);
  } catch (err) {
    console.error('GET PRODUCTS BY CATEGORY ERROR:', err);
    return next(new CustomError('Failed to fetch products', 500));
  }
};


export const fetchCategoryNames = async (req, res, next) => {
  try {
    const { categoryId } = req.query; // Get selected category ID from query params

    // Define filter condition
    const filter = categoryId ? { parentId: categoryId } : {}; // Fetch only subcategories of the selected category

    const categories = await getCached(
      `categoryNames:${categoryId || "all"}`,
      5 * 60 * 1000,
      () =>
        Category
          .find(filter) // Apply filter
          .select("name")
          .lean()
    );

    return sendResponse(res, 200, {
      data: categories,
    });
  } catch (error) {
    return next(new CustomError(error.message, 500));
  }
};


export const getProducts = async (req, res, next) => {
  const { categoryId, subcategory, priceRange, sortBy, query } = req.query;

  try {
    const done = startTimer("getProducts");

    // Page / limit are NOT part of the cache key: the full filtered + sorted
    // list is cached once and each page is sliced from it instantly.
    const cacheKey =
      "products:" +
      JSON.stringify({ categoryId, subcategory, priceRange, sortBy, query });

    const data = await getCached(cacheKey, CACHE_TTL_MS, async () => {
      const filter = {};

      if (categoryId) {
        filter['category.productCategory'] = categoryId;
      }

      if (subcategory) {
        if (Array.isArray(subcategory)) {
          filter['category.productSubcategory'] = { $in: subcategory };
        } else {
          filter['category.productSubcategory'] = subcategory;
        }
      }

      if (query) {
        const regexQuery = new RegExp(escapeRegex(query), "i");

        filter.$or = [
          { productName: regexQuery },
          { description: regexQuery },
          { tags: { $in: [regexQuery] } }
        ];
      }

      if (priceRange) {
        const [minPrice, maxPrice] = priceRange.split("-");

        filter['pricing.finalSalePrice.value'] = {
          $gte: minPrice,
          $lte: maxPrice
        };
      }

      // Products and gold rate are fetched in parallel.
      // lean() avoids unnecessary Mongoose document hydration.
      const dbDone = startTimer("getProducts db");
      const [products, goldRate] = await Promise.all([
        Product.find(filter)
          .select(
            "_id productName description pricing discount status featurerdImage gold createdAt"
          )
          .sort({ createdAt: -1 })
          .lean(),
        getGoldRate()
      ]);
      dbDone();

      let result = products.map((product) => {
        const goldrate =
          String(product?.gold?.type).toLowerCase() === 'k22'
            ? goldRate[0]?.k22
            : goldRate[0]?.k18;

        const { totalPrice, sellingPrice } = calculatePrice(
          product.pricing,
          product.discount,
          goldrate
        );

        const validate = validateDiscount(product?.discount);

        return {
          _id: product._id,
          productName: product.productName,
          description: product?.description,
          discount: validate ? product?.discount?.discountValue : 0,
          totalPrice,
          sellingPrice,
          status: product.status,
          featurerdImage: product?.featurerdImage,
          gold: product?.gold,
          createdAt: product?.createdAt
        };
      });

      if (sortBy === "readyToShip") {
        result = result.filter((a) =>
          a.gold?.orderType === 'Ready to ship orders'
        );
      } else if (sortBy === "madeToOrder") {
        result = result.filter((a) =>
          a.gold?.orderType === 'Made to orders'
        );
      } else if (sortBy === "priceLowToHigh") {
        result.sort((a, b) => a.sellingPrice - b.sellingPrice);
      } else if (sortBy === "priceHighToLow") {
        result.sort((a, b) => b.sellingPrice - a.sellingPrice);
      }

      return result;
    });

    done();
    return sendResponse(res, 200, paginate(req, res, data));

  } catch (err) {
    console.log(err);
    return next(new CustomError());
  }
};




export const getProductdetails = async (req, res, next) => {
  try {
    const done = startTimer("getProductdetails");

    const { id } = req.params

    const data = await Product.findOne({ _id: id }).populate({ path: 'category.productCategory category.productSubcategory', select: 'name' })

    // --------------------------------------------------
    // NULL CHECK -- REQUIRED
    //
    // If no product matches this id (deleted product,
    // stale/incorrect id saved somewhere like a hero
    // banner's Button Link, malformed id, etc.), findOne
    // returns null. Without this check, the very next
    // line (`const { category, tags } = data`) throws a
    // TypeError trying to destructure null, which the
    // catch block below turns into a generic, unhelpful
    // 500 "Internal Server Error" -- instead of a clear
    // 404 "Product not found".
    // --------------------------------------------------

    if (!data) {
      return next(new CustomError("Product not found", 404));
    }

    const { category, tags } = data;

    // Build a query to fetch similar products
    const query = {
      _id: { $ne: id }, // Exclude the current product
      $or: [
        { "category.productCategory": category.productCategory },
        { "category.productSubcategory": category.productSubcategory },
        { tags: { $in: tags } }, // At least one matching tag
      ],
    };

    // Gold rate, reviews and similar products do not depend on each other,
    // so they run at the same time instead of one after another.
    const [goldRate, allreviews, similarProductsRaw] = await Promise.all([
      getGoldRate(),

      // One reviews query only (approved reviews are filtered below)
      Review.find({ productId: id }),

      // Fetch similar products (limit to 12 results for performance)
      Product.find(query)
        .limit(12)
        .populate("category.productCategory category.productSubcategory", "name ")
        .lean()
    ]);

    const goldrate = String(data?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;

    const { totalPrice, sellingPrice, discountPercentage } = calculatePrice(
      data.pricing,
      data.discount,
      goldrate
    );

    // Only approved reviews count towards the rating
    const reviews = allreviews.filter((review) => review.status === 'APPROVED');

    // Calculate average rating out of 5
    const totalRatings = reviews.length;
    const totalRatingValue = reviews.reduce((acc, review) => acc + review.ratings, 0);
    const averageRating = totalRatings > 0 ? (totalRatingValue / totalRatings).toFixed(2) : 0;

    // Process similar products to include price calculations
    const similarProducts = similarProductsRaw.map((product) => {
      const goldrateSimilar = String(product?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;

      const { totalPrice, sellingPrice } = calculatePrice(
        product.pricing,
        product.discount,
        goldrateSimilar
      );

      return {
        ...product,
        totalPrice,
        sellingPrice,
        mrpdiscount: totalPrice - sellingPrice,
      };
    });

    done();

    return sendResponse(res, 200, {
      product: data, allreviews,
      totalPrice,
      sellingPrice,
      averageRating,
      totalRatings,
      discountPercentage: discountPercentage,
      mrpdiscount: totalPrice - sellingPrice,
      similarProducts
    });
  } catch (err) {
    console.error("Error in product:", err);
    return next(new CustomError());
  }
};

export const incProductCount = async (req, res, next) => {
  try {
    const { id } = req.params;

    // Increment and return the updated product in ONE query
    // (previously this was an update followed by a second findById)
    const product = await Product.findByIdAndUpdate(
      id,
      { $inc: { views: 1 } },
      { new: true }
    );

    return res.status(200).json(product);
  } catch (error) {
    return next(new CustomError(error.message));
  }
};

export const getPopularProducts = async (req, res, next) => {
  try {
    const product = await getCached("popularProducts", CACHE_TTL_MS, () =>
      Product
        .find()
        .sort({ views: -1 })
        .select("productName featurerdImage views")
        .limit(5)
        .lean()
    );

    return sendResponse(res, 200, { data: product })

  } catch (error) {
    return next(new CustomError(error.message));
  }
}


export const getorder = async (req, res, next) => {
  const { _id } = req.user
  try {

    const data = await Order.find({ userId: _id }).populate('products.productId', 'productName')
    return sendResponse(res, 200, data)

  } catch (err) {
    console.log(err);
    return next(new CustomError())
  }
}

export const getMaximumAmountOfProduct = async (req, res, next) => {
  try {

    const maxProduct = await getCached("maxProductAmount", CACHE_TTL_MS, () =>
      Product.findOne()
        .sort({ "pricing.finalSalePrice.value": -1 }) // Sort in descending order
        .select("productName pricing.finalSalePrice.value") // Select only necessary fields
        .lean()
    );

    return sendResponse(res, 200, maxProduct)


  } catch (error) {
    console.log(error); // was console.log(err) -- `err` was undefined here
    return next(new CustomError())
  }
}