import CryptoJS from 'crypto-js';
import dotenv from "dotenv"

dotenv.config()

const secretKey = process.env.CRYPTOJS_SECRET_KEY;

//  encrypt 
export const encryptPassword = (plainText) => {
    const encrypted = CryptoJS.AES.encrypt(plainText, secretKey).toString();
    return encrypted;
};

//  decrypt
export const decryptPassword = (cipherText) => {
    const bytes = CryptoJS.AES.decrypt(cipherText, secretKey);
    const decrypted = bytes.toString(CryptoJS.enc.Utf8);
    return decrypted;
};

export const comparePassword = (plainText, cipherText) => {
    const bytes = CryptoJS.AES.decrypt(cipherText, secretKey);
    const decrypted = bytes.toString(CryptoJS.enc.Utf8);

    return plainText === decrypted
}