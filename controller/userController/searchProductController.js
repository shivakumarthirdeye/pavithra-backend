import GoldRate from "../../models/adminModels/goldRateModel.js";
import Product from "../../models/adminModels/productModel.js";
import { calculatePrice, validateDiscount } from "./products.js";

export const searchProducts = async (req, res) => {
  try {
    const { query, subcategory, priceRange, sortBy } = req.query;

    // Check if query exists
    if (!query) {
      return res.status(400).json({ message: "Search query is required" });
    }

    // Step 1: Text search
    const textSearchResults = await Product.find(
      { $text: { $search: query } },
      { score: { $meta: "textScore" } } // Include relevance score
    )
      .sort({ score: { $meta: "textScore" } }); // Sort by relevance

    // Step 2: Regex search (fallback for partial matches)
    const regexQuery = new RegExp(query, "i");
    const regexSearchResults = await Product.find({
      $or: [
        { productName: regexQuery },
        { description: regexQuery },
        { tags: regexQuery },
      ],
    });

    // Combine and deduplicate results by _id
    let combinedResults = [
      ...new Map([
        ...textSearchResults,
        ...regexSearchResults
      ].map(item => [item._id, item])).values()
    ];

    // Apply filters AFTER the search results are obtained

    // Filter by subcategory
    if (subcategory) {
      combinedResults = combinedResults.filter(product =>
        product.category.productSubcategory.toString() === subcategory
      );
    }

    // Filter by price range (if given)
    if (priceRange) {
      const [minPrice, maxPrice] = priceRange.split("-");
      combinedResults = combinedResults.filter(product => {
        const price = product.pricing.finalSalePrice.value;
        return price >= minPrice && price <= maxPrice;
      });
    }

    // Sort by price (low to high or high to low)
    if (sortBy === "priceLowToHigh") {
      combinedResults.sort((a, b) =>
        a.pricing.finalSalePrice.value - b.pricing.finalSalePrice.value
      );
    } else if (sortBy === "priceHighToLow") {
      combinedResults.sort((a, b) =>
        b.pricing.finalSalePrice.value - a.pricing.finalSalePrice.value
      );
    }

    const goldRate = await GoldRate.find();

    let data = combinedResults.map((product) => {
      const validate = validateDiscount(product?.discount);

      const goldrate = String(product?.gold?.type).toLowerCase() === 'k22' ? goldRate[0]?.k22 : goldRate[0]?.k18;

      const { totalPrice, sellingPrice } = calculatePrice(
        product.pricing,
        product.discount,
        goldrate
      )

      return {
        ...product.toObject(),
        discount: validate ? product?.discount?.discountValue : 0,
        totalPrice,
        sellingPrice,
      }
    })

    // Return filtered and sorted results
    res.status(200).json(data);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
