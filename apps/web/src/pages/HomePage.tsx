import { SeoHead } from '../components/SeoHead'
import { HeroSection } from '../components/home/HeroSection'
import { ReaderVideo } from '../components/home/ReaderVideo'
import { AssistantMap } from '../components/home/AssistantMap'
import { DemoVideo, HowItWorks, ReaderTools, ShortAnswers } from '../components/home/HowItWorks'
import { useTranslation } from '../hooks/useTranslation'
import '../styles/home.css'

export function HomePage() {
  const { t } = useTranslation()

  return (
    <>
      <SeoHead title={t('home.hero.seoTitle')} description={t('home.hero.seoDescription')} />
      <HeroSection />
      <div className="home-page">
        <ReaderVideo />
        <AssistantMap />
        <DemoVideo />
        <HowItWorks />
        <ReaderTools />
        <ShortAnswers />
      </div>
    </>
  )
}
