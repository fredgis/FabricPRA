import { BlobServiceClient } from '@azure/storage-blob';
import { DefaultAzureCredential } from '@azure/identity';
import { AzureStorageConfig } from '../types';
import { logger } from './logger';

export class StorageService {
  private getBlobServiceClient(config: AzureStorageConfig): BlobServiceClient {
    const accountUrl = `https://${config.accountName}.blob.core.windows.net`;

    if (config.useManagedIdentity) {
      const credential = new DefaultAzureCredential();
      return new BlobServiceClient(accountUrl, credential);
    } else {
      // In production, use Azure Key Vault for connection strings
      throw new Error('Connection string authentication not implemented. Use Managed Identity.');
    }
  }

  async uploadFile(
    config: AzureStorageConfig,
    sourcePath: string,
    content: Buffer,
    onProgress?: (bytesUploaded: number) => void
  ): Promise<void> {
    logger.info(`Uploading file to Azure Storage: ${sourcePath}`);

    try {
      const blobServiceClient = this.getBlobServiceClient(config);
      const containerClient = blobServiceClient.getContainerClient(config.containerName);

      // Ensure container exists
      await containerClient.createIfNotExists();

      const blobPath = config.path ? `${config.path}/${sourcePath}` : sourcePath;
      const blockBlobClient = containerClient.getBlockBlobClient(blobPath);

      await blockBlobClient.upload(content, content.length, {
        onProgress: (progress) => {
          if (onProgress) {
            onProgress(progress.loadedBytes);
          }
        },
      });

      logger.info(`Successfully uploaded: ${blobPath}`);
    } catch (error) {
      logger.error(`Failed to upload file: ${error}`);
      throw error;
    }
  }

  async copyFiles(
    config: AzureStorageConfig,
    sourcePaths: string[],
    onProgress?: (fileIndex: number, bytesUploaded: number) => void | Promise<void>
  ): Promise<void> {
    logger.info(`Starting copy operation for ${sourcePaths.length} path(s)`);

    if (process.env.NODE_ENV === 'production') {
      throw new Error('StorageService.copyFiles: real OneLake-to-Blob copy not implemented yet. Mock data disabled in production.');
    }

    logger.warn('StorageService: using mock file content (development mode)');

    for (let i = 0; i < sourcePaths.length; i++) {
      const sourcePath = sourcePaths[i];

      // Mock file content for MVP - "Hello PRA"
      const mockContent = Buffer.from(`Hello PRA! This is a test file from ${sourcePath}`);

      await this.uploadFile(config, sourcePath, mockContent);

      if (onProgress) {
        await onProgress(i, mockContent.length);
      }
    }

    logger.info('Copy operation completed successfully');
  }
}
