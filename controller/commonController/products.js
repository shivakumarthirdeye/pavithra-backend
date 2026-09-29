import Product from "../../models/adminModels/productModel.js";
import sendResponse from "../../utils/sendResponse.js";

export const getFeaturedProducts = async (req, res) => {
  try {
    const products = await Product.find({ isFeaturedOnApp: true })
      .select("productName pricing.finalSalePrice media.photo featurerdImage status")
      .sort({ updatedAt: -1 })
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