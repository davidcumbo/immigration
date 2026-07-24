import axios from 'axios';

// Create an optimized axios instance
const api = axios.create({
  baseURL: '/api', // Replace with your actual base URL
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor for handling auth tokens and performance monitoring
api.interceptors.request.use(
  (config) => {
    // If you use local tokens, add them here
    // const token = localStorage.getItem('token');
    // if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor for intelligent error handling
api.interceptors.response.use(
  (response) => response,
  (error) => {
    // Handle global errors like 401 Unauthorized
    if (error.response?.status === 401) {
      // Redirect or clean session
    }
    return Promise.reject(error);
  }
);

export default api;
