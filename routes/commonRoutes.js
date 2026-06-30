import { Router } from "express";
import { getActiveCountries } from "../controller/commonController/countries.js";
import { getOfferBanner, updateOfferBannerField } from "../controller/commonController/getAllApearences.js";


const router = Router();

router.get('/active-countries', getActiveCountries);

router.get('/get-offer', getOfferBanner);
router.put('/update-offer', updateOfferBannerField);

export default router;