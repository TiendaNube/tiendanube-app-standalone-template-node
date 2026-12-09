import { faker } from "@faker-js/faker";
import { IProductRequest } from "@features/product";

export const generateProductMock = (): IProductRequest => {
  return {
    images: [
      {
        src: faker.image.url({ width: 72, height: 72 }),
      },
    ],
    name: {
      en: faker.commerce.productName(),
      pt: faker.commerce.productName(),
      es: faker.commerce.productName(),
    },
  };
};
