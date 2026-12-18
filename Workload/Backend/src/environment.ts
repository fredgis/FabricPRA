import 'dotenv/config';

if (process.env.NODE_ENV === 'production') {
  throw new Error('The v0.1 development API is not part of the FabricPRA v0.2 deployment.');
}
