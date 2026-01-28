/**
 * Client HTTP Axios avec interceptors pour l'authentification JWT
 * Gestion automatique du refresh token et retry des requêtes
 */

import axios, { AxiosInstance, AxiosError, InternalAxiosRequestConfig } from 'axios';
import { tokenStorage } from '@/lib/storage/tokens';
import { API_ENDPOINTS } from './endpoints';
import { API_BASE_URL } from './config';

// Flag pour éviter les boucles infinies de refresh
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (value?: unknown) => void;
  reject: (error?: unknown) => void;
}> = [];

const processQueue = (error: AxiosError | null, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Log de la base URL utilisée (uniquement en dev)
if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  console.log('🌐 API_BASE_URL =', API_BASE_URL);
}

/**
 * Instance Axios configurée pour l'API MaliEats
 * IMPORTANT: toutes les requêtes doivent utiliser des paths relatifs (ex: '/connexion')
 */
const http: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
    timeout: 30000, // 30 secondes
});

/**
 * Instance Axios \"nue\" (sans interceptors) pour le refresh token.
 * IMPORTANT: on garde baseURL identique, et on n'utilise que des paths relatifs.
 */
const refreshHttp = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 30000,
});

/**
 * Intercepteur de requête : ajoute le token JWT dans les headers
 */
http.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = tokenStorage.getAccessToken();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    
    // Log de la requête (uniquement en dev)
    if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
      const url = config.url || '';
      const fullUrl = url.startsWith('http') ? url : `${config.baseURL ?? ''}${url}`;
      console.log('📤 Request:', config.method?.toUpperCase(), fullUrl);
    }
    
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

/**
 * Intercepteur de réponse : gère les erreurs 401 et refresh automatique
 */
http.interceptors.response.use(
  (response) => {
    // Retourne directement les données (pas de wrapper {success, data})
    return response;
  },
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    // Si erreur 401 (non autorisé) et pas encore retry
    if (error.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing) {
        // Si déjà en train de refresh, mettre en queue
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            if (originalRequest.headers && token) {
              originalRequest.headers.Authorization = `Bearer ${token}`;
            }
            return http(originalRequest);
          })
          .catch((err) => {
            return Promise.reject(err);
          });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      const refreshToken = tokenStorage.getRefreshToken();

      if (!refreshToken) {
        // Pas de refresh token, déconnexion
        tokenStorage.clearTokens();
        if (typeof window !== 'undefined') {
          window.location.href = '/login';
        }
        processQueue(error, null);
        isRefreshing = false;
        return Promise.reject(error);
      }

      try {
        // Tenter le refresh
        const response = await refreshHttp.post<{ access_token: string; refresh_token: string }>(
          API_ENDPOINTS.AUTH.REFRESH, // '/refresh-token'
          { refresh_token: refreshToken }
        );

        const { access_token, refresh_token } = response.data;

        // Stocker les nouveaux tokens
        tokenStorage.setTokens(access_token, refresh_token);

        // Mettre à jour le header de la requête originale
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${access_token}`;
        }

        // Traiter la queue
        processQueue(null, access_token);
        isRefreshing = false;

        // Retry la requête originale
        return http(originalRequest);
      } catch (refreshError) {
        // Refresh échoué, déconnexion
        tokenStorage.clearTokens();
        processQueue(refreshError as AxiosError, null);
        isRefreshing = false;

        if (typeof window !== 'undefined') {
          window.location.href = '/login';
        }

        return Promise.reject(refreshError);
      }
    }

    // Autres erreurs : log détaillé et rejeter
    if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
      const url = error.config?.url || '';
      const fullUrl = url.startsWith('http')
        ? url
        : error.config?.baseURL
          ? `${error.config.baseURL}${url}`
          : url || 'Unknown URL';
      
      console.error('❌ API Error:', {
        method: error.config?.method?.toUpperCase(),
        url: fullUrl,
        status: error.response?.status,
        statusText: error.response?.statusText,
        message: error.message,
        isNetworkError: !error.response,
        isCORS: error.message.includes('CORS') || error.message.includes('Network Error'),
      });
    }
    
    return Promise.reject(error);
  }
);

export default http;
