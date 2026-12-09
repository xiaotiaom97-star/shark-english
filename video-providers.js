// The booking database and classroom UI do not depend on one video vendor.
export async function createVideoRoom(access, views) {
  if (access.provider === 'tencent') {
    const { default: TRTC } = await import('https://esm.sh/trtc-sdk-v5@5.21.2');
    const rtc = TRTC.create();
    rtc.on(TRTC.EVENT.REMOTE_VIDEO_AVAILABLE, ({userId,streamType}) => {
      rtc.startRemoteVideo({userId,streamType,view:views.remote});
    });
    return {
      async join() {
        await rtc.enterRoom({strRoomId:access.roomId,scene:'rtc',
          sdkAppId:access.sdkAppId,userId:access.userId,userSig:access.userSig});
        await rtc.startLocalAudio();
        await rtc.startLocalVideo({view:views.local});
      },
      async setMicrophone(on) { if(on) await rtc.startLocalAudio(); else await rtc.stopLocalAudio(); },
      async setCamera(on) { if(on) await rtc.startLocalVideo({view:views.local}); else await rtc.stopLocalVideo(); },
      async leave() {
        try { await rtc.stopLocalVideo(); } catch {}
        try { await rtc.stopLocalAudio(); } catch {}
        await rtc.exitRoom();
      }
    };
  }
  throw new Error('暂不支持此视频服务商');
}
