import JwtService from "../utils/jwtService.js";

export const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Access Denied: No Token Provided' });
  }

  try {
    const decoded = JwtService.verify(token);
    
    req.userId = decoded._id;  

    next(); 
  } catch (err) {
    return res.status(403).json({ message: 'Invalid or Expired Token' });
  }
};
