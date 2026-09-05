import Product from "../../models/adminModels/productModel.js";
import sendResponse from "../../utils/sendResponse.js";

export const getFeaturedProducts = async (req, res) => {
  try {
    // TEMP DIAGNOSTIC — remove after checking
    const all = await Product.find({}).select("productName status isFeaturedOnApp").lean();
    console.log("ALL PRODUCTS:", JSON.stringify(all, null, 2));

    const products = await Product.find({
      isFeaturedOnApp: true,
      status: "PUBLISHED"
    })
      .select("productName pricing.finalSalePrice media.photo featurerdImage")
      .limit(10)
      .lean();

    return sendResponse(res, 200, products);
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch featured products",
      error: err.message,
    });
  }
};