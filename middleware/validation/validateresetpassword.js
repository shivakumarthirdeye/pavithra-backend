import { check, validationResult } from 'express-validator';
import CustomError from '../../utils/customError.js';

export const validateResetPassword = [
    check('password')
        .isLength({ min: 6 })
        .withMessage('Password must be at least 6 characters long'),

    check('confirmPassword')
        .custom((value, { req }) => {
            if (value !== req.body.password) {
                throw new Error('Confirm Password does not match Password');
            }
            return true;
        }),

    (req, res, next) => {

        const errors = validationResult(req);

        if (!errors.isEmpty()) {
            const firstError = errors.array()[0].msg;
            return next(new CustomError(firstError, 400))

        }
        next();
    },
];
