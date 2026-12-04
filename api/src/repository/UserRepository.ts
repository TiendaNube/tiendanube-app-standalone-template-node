import fs from "node:fs";
import path from "node:path";
import low from "lowdb";
import FileSync from "lowdb/adapters/FileSync";
import { TiendanubeAuthInterface } from "@features/auth";
import { HttpErrorException, encryptToken, decryptToken, isEncryptedToken } from "@utils";

/**
 * this repository is temporary, please use real database to production mode
 */

interface IDatabase {
  credentials: TiendanubeAuthInterface[];
}

const databasePath = path.resolve("db.json");
fs.closeSync(fs.openSync(databasePath, "a", 0o600));
fs.chmodSync(databasePath, 0o600);
const adapter = new FileSync<IDatabase>(databasePath);
const database = low(adapter);
database.defaults({ credentials: [] }).write();
const tokenContext = (user_id?: number) => `tiendanube:${user_id}`;

class UserRepository {
  encryptLegacyCredentials() {
    const credentials = database.get("credentials").value();
    const legacy = credentials.filter((credential) => !isEncryptedToken(credential.access_token));
    if (!legacy.length) return;
    legacy.forEach((credential) => {
      credential.access_token = typeof credential.access_token === "string"
        ? encryptToken(credential.access_token, tokenContext(credential.user_id))
        : undefined;
    });
    database.set("credentials", credentials).write();
  }

  save(credential: TiendanubeAuthInterface) {
    this.createOrUpdate({
      ...credential,
      access_token: encryptToken(credential.access_token as string, tokenContext(credential.user_id)),
    });
  }

  findOne(user_id: number) {
    const credentials = database.get("credentials").value();
    const store = this.findValueFromProperty<TiendanubeAuthInterface, number>(
      "user_id",
      credentials,
      user_id
    );

    let access_token: string | undefined;
    try {
      access_token = store && decryptToken(store.access_token as string, tokenContext(user_id));
    } catch {
      access_token = undefined;
    }

    if (!store || !access_token) {
      throw new HttpErrorException(`${user_id} not found`).setStatusCode(404);
    }

    return { ...store, access_token };
  }

  private createOrUpdate(data: TiendanubeAuthInterface) {
    const credentials = database.get("credentials").value();
    const hasCredentials = this.findValueFromProperty<TiendanubeAuthInterface>(
      "user_id",
      credentials,
      data.user_id
    );

    if (hasCredentials) {
      const index = credentials.findIndex(
        (credential) => credential.user_id === data.user_id
      );
      credentials.splice(index, 1, data);
    } else {
      credentials.push(data);
    }
    database.set("credentials", credentials).write();
  }

  private findValueFromProperty<T, K = any>(
    property: string,
    list: T[],
    value: K
  ): T | undefined {
    const findValue = list?.find(
      (values) => (values as any)[property] === value
    );

    return findValue;
  }
}

export default new UserRepository();
