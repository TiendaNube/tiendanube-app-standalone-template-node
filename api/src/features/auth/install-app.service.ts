import { tiendanubeAuthClient } from "@config";
import { BadRequestException } from "@utils";
import { userRepository } from "@repository";
import { TiendanubeAuthRequest, TiendanubeAuthInterface } from "@features/auth";

class InstallAppService {
  public async install(code: string): Promise<TiendanubeAuthInterface> {
    if (!code) {
      throw new BadRequestException("The authorization code not found");
    }

    const body: TiendanubeAuthRequest = {
      client_id: process.env.CLIENT_ID as string,
      client_secret: process.env.CLIENT_SECRET as string,
      grant_type: "authorization_code",
      code: code,
    };

    let authenticateResponse: TiendanubeAuthInterface;
    try {
      authenticateResponse = await this.authenticateApp(body);
    } catch (e) {
      throw new BadRequestException("Unable to authorize application");
    }

    // Reject invalid OAuth responses before persisting credentials or creating a session.
    const userId = Number(authenticateResponse?.user_id);
    if (authenticateResponse?.error || !/^[1-9]\d*$/.test(String(authenticateResponse?.user_id)) ||
      !Number.isSafeInteger(userId) ||
      typeof authenticateResponse?.access_token !== "string" || !authenticateResponse.access_token.trim()) {
      throw new BadRequestException("Invalid authorization response");
    }

    const credentials: TiendanubeAuthInterface = {
      access_token: authenticateResponse.access_token,
      token_type: authenticateResponse.token_type,
      scope: authenticateResponse.scope,
      user_id: userId,
    };

    // Insert response of Authentication API at db.json file
    userRepository.save(credentials);

    return credentials;
  }



  private async authenticateApp(
    body: TiendanubeAuthRequest
  ): Promise<TiendanubeAuthInterface> {
    return tiendanubeAuthClient.post("/", body);
  }
}

export default new InstallAppService();
