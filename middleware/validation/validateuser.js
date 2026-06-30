import { check, validationResult } from 'express-validator';
import CustomError from '../../utils/customError.js';

export const validateUser = [
    check('firstName').notEmpty().withMessage('Name is required'),
    check('email').isEmail().withMessage('Please include a valid email'),
    check('phone').isMobilePhone().withMessage('Please include a valid phone number'),
    
    (req, res, next) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            const firstError = errors.array()[0].msg;
            return next(new CustomError(firstError, 400))

        }
        next();
    },
];