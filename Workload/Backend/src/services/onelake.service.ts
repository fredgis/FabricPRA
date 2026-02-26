import { OneLakeDirectory } from '../types';
import { logger } from './logger';

/**
 * OneLake directory listing service.
 * Returns mock data in development; throws in production to prevent accidental use.
 */
export class OneLakeService {
  async getDirectories(path: string = '/'): Promise<OneLakeDirectory[]> {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('OneLakeService: mock service not available in production. Use the frontend OneLakeClient instead.');
    }

    logger.warn('OneLakeService: returning mock data (development mode)');
    logger.info(`Fetching OneLake directories for path: ${path}`);

    // Mock data for MVP - "Hello PRA"
    const mockDirectories: OneLakeDirectory[] = [
      {
        id: '1',
        name: 'workspace1',
        path: '/workspace1',
        isDirectory: true,
        children: [
          {
            id: '1-1',
            name: 'lakehouse1',
            path: '/workspace1/lakehouse1',
            isDirectory: true,
            children: [
              {
                id: '1-1-1',
                name: 'Files',
                path: '/workspace1/lakehouse1/Files',
                isDirectory: true,
                children: [
                  {
                    id: '1-1-1-1',
                    name: 'sample.csv',
                    path: '/workspace1/lakehouse1/Files/sample.csv',
                    isDirectory: false,
                  },
                  {
                    id: '1-1-1-2',
                    name: 'data',
                    path: '/workspace1/lakehouse1/Files/data',
                    isDirectory: true,
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        id: '2',
        name: 'workspace2',
        path: '/workspace2',
        isDirectory: true,
        children: [
          {
            id: '2-1',
            name: 'lakehouse2',
            path: '/workspace2/lakehouse2',
            isDirectory: true,
          },
        ],
      },
    ];

    return mockDirectories;
  }
}
