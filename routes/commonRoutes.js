import { Router } from "express";
import { getActiveCountries } from "../controller/commonController/countries.js";
import { getOfferBanner, updateOfferBannerField } from "../controller/commonController/getAllApearences.js";
import { getFeaturedProducts } from "../controller/commonController/products.js";

const router = Router();

router.get('/active-countries', getActiveCountries);

router.get('/get-offer', getOfferBanner);
router.put('/update-offer', updateOfferBannerField);

router.get('/featured-products', getFeaturedProducts);

export default router;