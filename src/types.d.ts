declare global {
  namespace PrismaJson {
    type Variants = Array<{
      value: string
      options: string[]
    }>

    type ProductTranslations = Array<{
      id: number
      name: string
      description: string
      languageId: string
    }>

    type Receiver = {
      name: string
      phone: string
      address: string
    }
  }
}

export {}
