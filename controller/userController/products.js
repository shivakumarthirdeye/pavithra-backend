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

  // console.log('goldPrice', goldPrice);
  // console.log('makingChargesPercentage', makingChargesPercentage);
  // console.log('stoneCharges', stoneCharges);
  // console.log('diamondCost', diamondCost);
  // console.log('polkiCost', polkiCost);
  // console.log('gstPercentage', gstPercentage);
  // Apply percentage-based making charges
  const makingCharges = (goldPrice * makingChargesPercentage) / 100;
  // console.log('makingCharges', makingCharges);

  // const makingCharges = (makingChargesPercentage / 100) * goldPrice;

  // Calculate subtotal before GST
  const subtotal = goldPrice + makingCharges + stoneCharges + diamondCost + polkiCost;
  // console.log('subtotal', subtotal);


  // Apply percentage-based GST
  const gst = (gstPercentage / 100) * subtotal;
  // console.log('gst', gst);


  // Total price including GST
  const total = subtotal + gst;
  // console.log('total', total);


  // Apply discount if valid
  const discountPercentage = validate ? discount?.discountValue : 0;
  const sellingPrice = total - (total * discountPercentage) / 100;
  // console.log('sellingPrice', sellingPrice);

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
  const { id } = req.params

  try {
    const products = await Product.find({ 'category.productCategory': id }).populate('category.productCategory').sort({ createdAt: -1 });

    const goldRate = await GoldRate.find();

    const data = products.map((product) => {

      const goldrate = String(product?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;

      const { totalPrice, sellingPrice } = calculatePrice(
        product.pricing,
        product.discount,
        goldrate
      );
      const validate = validateDiscount(product?.discount)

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

    return sendResponse(res, 200, data)
  } catch (err) {
    console.log(err);
    return next(new CustomError("Failed to fetch products", 500))
  }
};

export const fetchCategoryNames = async (req, res, next) => {
  try {
    const { categoryId } = req.query; // Get selected category ID from query params

    // Define filter condition
    const filter = categoryId ? { parentId: categoryId } : {}; // Fetch only subcategories of the selected category

    const categories = await Category
      .find(filter) // Apply filter
      .select("name")
      .lean();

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
    // Initialize the filter object
    let filter = {};

    // Step 1: Apply categoryId filter if provided
    if (categoryId) {
      filter['category.productCategory'] = categoryId;
    }

    // Step 2: Apply subcategory filter if provided
    if (subcategory) {
      if (Array.isArray(subcategory)) {
        filter['category.productSubcategory'] = { $in: subcategory };
      } else {
        filter['category.productSubcategory'] = subcategory;
      }
    }

    // Step 3: Apply text search filter if query is provided
    if (query) {
      const regexQuery = new RegExp(query, "i"); // Case-insensitive search
      filter.$or = [
        { productName: regexQuery },
        { description: regexQuery },
        { tags: { $in: [regexQuery] } }
      ];
    }

    // Step 4: Apply price range filter if provided
    if (priceRange) {
      const [minPrice, maxPrice] = priceRange.split("-");
      filter['pricing.finalSalePrice.value'] = { $gte: minPrice, $lte: maxPrice };
    }

    // Step 5: Find products with the filters applied
    let products = await Product.find(filter).sort({ createdAt: -1 });



    const goldRate = await GoldRate.find();


    // Step 7: Map the products to the desired format
    let data = products.map((product) => {


      const goldrate = String(product?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;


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
    // console.log('data========================', data);

    // Step 6: Apply sorting if requested
    if (sortBy === "readyToShip") {
      data = data.filter((a) =>
        a.gold.orderType === 'Ready to ship orders'
      )
    }
    else if (sortBy === "madeToOrder") {
      data = data.filter((a) =>
        a.gold.orderType === 'Made to orders'
      )
    }
    else if (sortBy === "priceLowToHigh") {
      data = data.sort((a, b) =>
        a.sellingPrice - b.sellingPrice
      );
    } else if (sortBy === "priceHighToLow") {
      data = data.sort((a, b) =>
        b.sellingPrice - a.sellingPrice
      );
    }

    // Step 8: Return the response with the filtered and formatted data
    return sendResponse(res, 200, data);
  } catch (err) {
    console.log(err);
    return next(new CustomError());
  }
};



export const getProductdetails = async (req, res, next) => {
  try {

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

    const goldRate = await GoldRate.find();

    const goldrate = String(data?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;

    const { totalPrice, sellingPrice, discountPercentage } = calculatePrice(
      data.pricing,
      data.discount,
      goldrate
    );

    const allreviews = await Review.find({ productId: id })

    // Fetch reviews and calculate total rating
    const reviews = await Review.find({ productId: id, status: 'APPROVED' });

    // Calculate average rating out of 5
    const totalRatings = reviews.length;
    const totalRatingValue = reviews.reduce((acc, review) => acc + review.ratings, 0);
    const averageRating = totalRatings > 0 ? (totalRatingValue / totalRatings).toFixed(2) : 0;

    // Fetch similar products (limit to 10 results for performance)
    const similarProductsRaw = await Product.find(query)
      .limit(12)
      .populate("category.productCategory category.productSubcategory", "name ");
    // Process similar products to include price calculations
    const similarProducts = similarProductsRaw.map((product) => {
      const goldrateSimilar = String(product?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;

      const { totalPrice, sellingPrice } = calculatePrice(
        product.pricing,
        product.discount,
        goldrateSimilar
      );

      return {
        ...product.toObject(),
        totalPrice,
        sellingPrice,
        mrpdiscount: totalPrice - sellingPrice,
      };
    });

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


    await Product.findByIdAndUpdate(
      id,
      { $inc: { views: 1 } },
      { new: true }
    );

    const product = await Product.findById(id);

    return res.status(200).json(product);
  } catch (error) {
    return next(new CustomError(error.message));
  }
};

export const getPopularProducts = async (req, res, next) => {
  try {
    const product = await Product
      .find()
      .sort({ views: -1 })
      .select("productName featurerdImage views")
      .limit(5)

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

    const maxProduct = await Product.findOne()
      .sort({ "pricing.finalSalePrice.value": -1 }) // Sort in descending order
      .select("productName pricing.finalSalePrice.value"); // Select only necessary fields

    sendResponse(res, 200, maxProduct)


  } catch (error) {
    console.log(err);
    return next(new CustomError())
  }
}
