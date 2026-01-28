/**
 * Service d'authentification
 * Gère la connexion, déconnexion, refresh token et récupération du profil
 */

import http from '@/lib/api/http';
import { API_ENDPOINTS } from '@/lib/api/endpoints';
import { apiUrl } from '@/lib/api/url';
import { tokenStorage } from '@/lib/storage/tokens';
import { AuthResponseDTO, ProfileDTO } from '@/lib/types/backend';
import { User } from '@/lib/types/frontend';
import { mapProfileToUser } from '@/lib/mappers/authMapper';

export interface LoginCredentials {
  username: string; // ⚠️ Backend attend "username" et non "email"
  password: string;
}

export interface RefreshTokenRequest {
  refresh_token: string; // ⚠️ Backend attend "refresh_token" et non "refreshToken"
}

/**
 * Service d'authentification
 */
export const authService = {
  /**
   * Connexion utilisateur
   * @param credentials Les identifiants (username/email et password)
   * @returns L'utilisateur connecté avec les tokens stockés
   */
  async login(credentials: LoginCredentials): Promise<User> {
    try {
      // Appel API de connexion via fetch
      const response = await fetch("https://confused-farah-malieats-e30e6967.koyeb.app/connexion", {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          username: credentials.username, // ⚠️ Utiliser "username"
          password: credentials.password,
        }),
      });
      console.log(response);
      

      if (!response.ok) {
        throw new Error('Erreur de connexion');
      }

      const data = await response.json();
      console.log("response", response);
      
      const { access_token, refresh_token } = data;

      // Stocker les tokens
      tokenStorage.setTokens(access_token, refresh_token);

      // Récupérer le profil utilisateur
      const user = await this.getProfile();

      return user;
    } catch (error) {
      console.error('Login error:', error);
      throw error;
    }
  },

  /**
   * Récupère le profil de l'utilisateur connecté
   * @returns Le profil utilisateur
   */
  async getProfile(): Promise<User> {
    try {
      const response = await http.get<ProfileDTO>(API_ENDPOINTS.AUTH.PROFILE);
      const profile = response.data;

      // Mapper vers User frontend
      const user = mapProfileToUser(profile);

      // Ajouter restaurantId si disponible (depuis userType ou autre champ)
      // Note: Le backend ne retourne pas explicitement restaurantId dans ProfileDTO
      // Il faudra peut-être l'ajouter côté backend ou le récupérer autrement
      if (profile.userType === 'RESTAURANT') {
        // TODO: Récupérer restaurantId depuis un autre endpoint si nécessaire
        // Pour l'instant, on peut utiliser l'ID utilisateur comme fallback
        // (user).restaurantId = profile.id; // Fallback temporaire
      }

      return user;
    } catch (error) {
      console.error('Get profile error:', error);
      throw error;
    }
  },

  /**
   * Rafraîchit le token d'accès
   * @returns Les nouveaux tokens
   */
  async refreshToken(): Promise<{ access_token: string; refresh_token: string }> {
    const refreshToken = tokenStorage.getRefreshToken();

    if (!refreshToken) {
      throw new Error('No refresh token available');
    }

    try {
      const response = await http.post<AuthResponseDTO>(API_ENDPOINTS.AUTH.REFRESH, {
        refresh_token: refreshToken, // ⚠️ Utiliser "refresh_token"
      });

      const { access_token, refresh_token } = response.data;

      // Stocker les nouveaux tokens
      tokenStorage.setTokens(access_token, refresh_token);

      return { access_token, refresh_token };
    } catch (error) {
      console.error('Refresh token error:', error);
      // En cas d'erreur, nettoyer les tokens
      tokenStorage.clearTokens();
      throw error;
    }
  },

  /**
   * Déconnexion utilisateur
   */
  async logout(): Promise<void> {
    try {
      // Appel API de déconnexion (optionnel, peut échouer si token invalide)
      await http.post(API_ENDPOINTS.AUTH.LOGOUT).catch(() => {
        // Ignorer les erreurs de déconnexion (token peut être déjà expiré)
      });
    } finally {
      // Toujours nettoyer les tokens localement
      tokenStorage.clearTokens();
    }
  },

  /**
   * Vérifie si l'utilisateur est connecté
   * @returns true si un token est présent, false sinon
   */
  isAuthenticated(): boolean {
    return tokenStorage.hasAccessToken();
  },
};
