import { CreateFileUploadUseCase, Params as CParams, Output as COutput } from './use-cases/create-file-upload.use-case'
import { CompleteFileUploadUseCase, Params as KParams, Output as KOutput } from './use-cases/complete-file-upload.use-case'
import { UploadFileUseCase, Params as UParams, Output as UOutput } from './use-cases/upload-file.use-case'
import { ListFilesUseCase, Params as ListParams, Output as ListOutput } from './use-cases/list-files.use-case'
import { GetFileUseCase, Params as GParams, Output as GOutput } from './use-cases/get-file.use-case'
import { DownloadFileUseCase, Params as DParams, Output as DOutput } from './use-cases/download-file.use-case'
import { CreateFileDownloadUrlUseCase, Params as LParams, Output as LOutput } from './use-cases/create-file-download-url.use-case'
import { DeleteFileUseCase, Params as XParams, Output as XOutput } from './use-cases/delete-file.use-case'
import { PurgeExpiredFilesUseCase, Params as PParams, Output as POutput } from './use-cases/purge-expired-files.use-case'
import { CreateFileThumbnailUploadUseCase, Params as TCParams, Output as TCOutput } from './use-cases/create-file-thumbnail-upload.use-case'
import { CompleteFileThumbnailUploadUseCase, Params as TKParams, Output as TKOutput } from './use-cases/complete-file-thumbnail-upload.use-case'
import { UploadFileThumbnailUseCase, Params as TUParams, Output as TUOutput } from './use-cases/upload-file-thumbnail.use-case'

export async function createFileUpload (props: CParams): Promise<COutput> {
    const createFileUploadUseCase = new CreateFileUploadUseCase()
    return createFileUploadUseCase.execute(props)
}

export async function completeFileUpload (props: KParams): Promise<KOutput> {
    const completeFileUploadUseCase = new CompleteFileUploadUseCase()
    return completeFileUploadUseCase.execute(props)
}

export async function uploadFile (props: UParams): Promise<UOutput> {
    const uploadFileUseCase = new UploadFileUseCase()
    return uploadFileUseCase.execute(props)
}

export async function listFiles (props: ListParams): Promise<ListOutput> {
    const listFilesUseCase = new ListFilesUseCase()
    return listFilesUseCase.execute(props)
}

export async function getFile (props: GParams): Promise<GOutput> {
    const getFileUseCase = new GetFileUseCase()
    return getFileUseCase.execute(props)
}

export async function downloadFile (props: DParams): Promise<DOutput> {
    const downloadFileUseCase = new DownloadFileUseCase()
    return downloadFileUseCase.execute(props)
}

export async function createFileDownloadUrl (props: LParams): Promise<LOutput> {
    const createFileDownloadUrlUseCase = new CreateFileDownloadUrlUseCase()
    return createFileDownloadUrlUseCase.execute(props)
}

export async function deleteFile (props: XParams): Promise<XOutput> {
    const deleteFileUseCase = new DeleteFileUseCase()
    return deleteFileUseCase.execute(props)
}

export async function purgeExpiredFiles (props: PParams): Promise<POutput> {
    const purgeExpiredFilesUseCase = new PurgeExpiredFilesUseCase()
    return purgeExpiredFilesUseCase.execute(props)
}

export async function createFileThumbnailUpload (props: TCParams): Promise<TCOutput> {
    const createFileThumbnailUploadUseCase = new CreateFileThumbnailUploadUseCase()
    return createFileThumbnailUploadUseCase.execute(props)
}

export async function completeFileThumbnailUpload (props: TKParams): Promise<TKOutput> {
    const completeFileThumbnailUploadUseCase = new CompleteFileThumbnailUploadUseCase()
    return completeFileThumbnailUploadUseCase.execute(props)
}

export async function uploadFileThumbnail (props: TUParams): Promise<TUOutput> {
    const uploadFileThumbnailUseCase = new UploadFileThumbnailUseCase()
    return uploadFileThumbnailUseCase.execute(props)
}
