import { SeoHead } from '../components/SeoHead'
import { Closing, HeroSection } from '../components/home/HeroSection'
import { DemoVideos } from '../components/home/DemoVideos'
import { AssistantMap } from '../components/home/AssistantMap'
import { HowItWorks, ReaderTools, ShortAnswers } from '../components/home/HowItWorks'
import { useTranslation } from '../hooks/useTranslation'
import '../styles/home.css'

export function HomePage() {
  const { t } = useTranslation()

  return (
    <>
      <SeoHead title={t('home.hero.seoTitle')} description={t('home.hero.seoDescription')} />
      <HeroSection />
      <div className="home-page">
        <DemoVideos />
        <AssistantMap />
        <HowItWorks />
        <ReaderTools />
        <ShortAnswers />
        <Closing />
      </div>
    </>
  )
}
