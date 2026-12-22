import { OutreachCreateInput } from './qualification.dto';

export function buildOutreach(name: string, input: OutreachCreateInput) {
  const followUp = input.purpose === 'follow_up';
  const note = input.contentNote?.trim();
  const offer = input.language === 'ar'
    ? ({
      product_trial:'حابين نتكلم معاك عن إمكانية تجربة كورة من منتجاتنا في الملعب ومشاركة رأيك الصريح فيها.',
      affiliate:'حابين نتكلم معاك عن إمكانية التعاون بكود خصم لمتابعينك وعمولة على المبيعات، ونتفق مع بعض على التفاصيل.',
      both:'حابين نتكلم معاك عن إمكانية تجربة كورة من منتجاتنا في الملعب، وكمان عن التعاون بكود خصم لمتابعينك وعمولة على المبيعات لو الفكرة مناسبة ليك.',
    })[input.offer]
    : ({
      product_trial:'We would love to discuss a KORA ball trial on the pitch and hear your honest feedback.',
      affiliate:'We would love to explore a follower discount code and sales-based commission, with the details agreed together.',
      both:'We would love to discuss a KORA ball trial and a potential follower discount code and sales-based commission if it is a good fit.',
    })[input.offer];
  const subject = input.channel !== 'email' ? null : input.language === 'ar'
    ? (followUp ? 'متابعة بخصوص التعاون مع KORA' : 'فرصة تعاون مع KORA')
    : (followUp ? 'Following up on KORA collaboration' : 'KORA collaboration opportunity');
  const body = input.language === 'ar'
    ? [
      'أهلاً يا ' + name + ' ⚽',
      followUp ? 'بنتابع معاك بخصوص فكرة التعاون مع KORA. لو الوقت مناسب ليك، يسعدنا نتكلم في التفاصيل.' :
        'إحنا فريق KORA، براند مصري متخصص في الكرات الرياضية بتصميم مصري وهندسة ألمانية.',
      note ? 'لفت نظرنا في محتواك: ' + note : null,
      offer,
      'لو الفكرة مناسبة ليك، ياريت تقول لنا إيه الطريقة الأنسب نتواصل بيها. شكراً على وقتك!',
      'KORA Team',
    ].filter(Boolean).join('\n\n')
    : [
      'Hi ' + name + ',',
      followUp ? 'We are following up about a possible collaboration with KORA. If it is a good time, we would be happy to discuss the details.' :
        'We are KORA, an Egyptian sports ball brand with Egyptian design and German engineering.',
      note ? 'Something that stood out in your content: ' + note : null,
      offer,
      'If you are interested, let us know the best way to connect. Thank you for your time!',
      'KORA Team',
    ].filter(Boolean).join('\n\n');
  return { subject, body };
}
