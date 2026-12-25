import { photoSize } from "./shrinkPhoto";

it("una foto grande se reduce a 1600 por su lado más largo", () => {
  expect(photoSize(3000, 4000)).toEqual({ width: 1200, height: 1600 });
  expect(photoSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
});

it("una foto más pequeña que 1600 no se agranda", () => {
  expect(photoSize(800, 1200)).toEqual({ width: 800, height: 1200 });
});
